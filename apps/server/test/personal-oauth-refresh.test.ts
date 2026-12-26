import { randomUUID } from 'node:crypto';
import { expect, it, onTestFinished, vi } from 'vitest';
import { connectMcpCatalogue } from '@opencrane/projections/postgres';
import { connectionProfiles } from '@opencrane/projections/connection-profiles';
import type { Db } from '@opencrane/projections/db';
import { myToolsSchema } from '@opencrane/protocol/personal-connections';
import { registerMyTools } from '../src/integrations/my-tools.ts';
import { readOwnConnectionProfile } from '@opencrane/tools-accounts/own-profile';
import { personalOAuthRefresh } from '@opencrane/tools-accounts/oauth/refresh';
import { revokePersonalOAuth } from '@opencrane/tools-accounts/oauth/revoke';
import { foldConnection } from '@opencrane/models/bearer-connections';
import {
  readConnectionSelection,
  changeConnectionSelection,
} from '@opencrane/models/connection-selection';
import { readToolPolicy, setToolPolicy } from '@opencrane/models/tool-policy';
import { envelope } from '@opencrane/event-store/model-event';
import { history } from '@opencrane/event-store/event-history';
import { startConsent, providerDecision } from './support/connections/oauth-consent.ts';
import { personalOAuthFixture } from './support/connections/personal-oauth.ts';
import { turnToolReaders } from '@opencrane/tools-offers/turn-readers';

async function connectedFixture(refreshable = true, beforeRefresh?: () => Promise<void>) {
  const fixture = await personalOAuthFixture(undefined, beforeRefresh);
  const { options, setup } = fixture;
  await connectionProfiles.create(setup.db);
  await setup.project();
  const catalogue = connectMcpCatalogue(setup.databaseUrl!);
  onTestFinished(catalogue.close);
  registerMyTools(fixture.app, fixture.config, options, catalogue);
  await controls(fixture, { expiresIn: 60, refuseRefresh: false, refreshable });
  const connection = await connect(fixture);
  const settings = { store: options.store, binding: options.binding,
    ...options.personalOAuth, loadConfiguration: options.loadOAuthConfiguration };
  const refresh = personalOAuthRefresh(settings);
  async function selection() {
    return readConnectionSelection(setup.nats.store, setup.binding, 'alice', setup.serverId,
      { loadConfiguration: options.loadOAuthConfiguration });
  }
  async function profile() {
    const rows = await history(setup.nats.store,
      `connection-alice-${setup.serverId}-${connection.profileId}`, 'test',
      performance.now() + 10_000);
    return foldConnection(rows);
  }
  return { ...fixture, connection, refresh, selection, profile, settings };
}

type Fixture = Awaited<ReturnType<typeof personalOAuthFixture>>;
async function controls(fixture: Fixture, payload: object) {
  const response = await fixture.provider.app.inject({ method: 'POST', url: '/controls', payload });
  expect(response.statusCode, response.body).toBe(200);
}
async function connect(fixture: Fixture) {
  const consent = await startConsent(fixture, fixture.sessionCookie);
  const callback = await providerDecision(fixture, consent.consentUrl, 'allow');
  const reply = await fixture.app.inject({ url: callback, headers: { cookie: consent.cookie } });
  expect(reply.statusCode, reply.body + JSON.stringify(fixture.logs)).toBe(302);
  return consent;
}
async function expire(fixture: Awaited<ReturnType<typeof connectedFixture>>, expiresIn = 3600) {
  const state = await fixture.profile();
  const activation = state.data?.activation;
  expect(activation?.reason).toBe('oauth_confirmed');
  if (activation?.reason !== 'oauth_confirmed') throw new Error('Missing OAuth account');
  const clock = vi.spyOn(Date, 'now').mockReturnValue(activation.account.expiresAt + 100);
  function restoreClock() {
    clock.mockRestore();
  }
  onTestFinished(restoreClock);
  await controls(fixture, { expiresIn, refuseRefresh: false });
}

async function refreshesAtTurnStart() {
  const fixture = await connectedFixture();
  await expire(fixture);
  expect(await fixture.selection()).toMatchObject({ status: 'unavailable' });
  const readers = turnToolReaders({ silo: 'test', store: fixture.options.store,
    binding: fixture.options.binding, loadOAuthConfiguration: fixture.options.loadOAuthConfiguration,
    preparePersonalOAuth: fixture.refresh });
  // Read through the same entry point that prepares a chat turn's selected accounts.
  await readers.readSelection('alice', fixture.setup.serverId, 'assistant');
  expect(await fixture.selection()).toMatchObject({ status: 'verified', generation: 2 });
  expect(fixture.provider.refreshes()).toBe(1);
  await fixture.refresh('alice', fixture.setup.serverId);
  expect(fixture.provider.refreshes()).toBe(1);
  const state = await fixture.profile();
  expect(state.refreshAttempt).toBeUndefined();
  const publicText = JSON.stringify({ state, logs: fixture.logs });
  for (const material of fixture.provider.materials()) {
    expect(publicText).not.toContain(material);
  }
}
it('refreshes an expired selected account before preparing the chat turn',
  refreshesAtTurnStart, 120_000);

async function expiryNeedsNoAttention() {
  const fixture = await connectedFixture();
  await expire(fixture);
  const before = await fixture.profile();
  expect(await fixture.selection()).toMatchObject({ status: 'unavailable' });
  const status = await fixture.app.inject({ url: '/api/my/tools', headers: fixture.headers });
  const tools = myToolsSchema.parse(status.json());
  expect(tools).toMatchObject({ rows: [{ status: 'ready', connected: true }] });
  expect(tools.rows[0]).not.toHaveProperty('reconnect');
  const readOptions = { loadConfiguration: fixture.options.loadOAuthConfiguration,
    includeExpiredOAuth: true };
  const selection = await readConnectionSelection(fixture.options.store, fixture.options.binding,
    'alice', fixture.setup.serverId, readOptions);
  expect(selection).toMatchObject({ status: 'refresh_required' });
  expect(fixture.provider.refreshes()).toBe(0);
  expect((await fixture.profile()).sequence).toBe(before.sequence);
}
it('keeps a renewable expired account connected without refreshing from a status read',
  expiryNeedsNoAttention, 120_000);

async function recoverCatalogue(fixture: Awaited<ReturnType<typeof connectedFixture>>) {
  const { setup } = fixture;
  const policy = await readToolPolicy(setup.nats.store, 'test', setup.serverId);
  if (!policy.catalogue) throw new Error('Missing catalogue');
  const subject = `mcp-${setup.serverId}`;
  const checkedAt = new Date(Date.now()).toISOString();
  const failed = { serverId: setup.serverId, outcome: 'failed', checkedAt,
    reason: 'catalogue_watch_unavailable' };
  const failure = envelope('test', subject, 'mcp.catalogue_checked', failed);
  await setup.nats.seed([failure]);
  expect(await fixture.selection()).toMatchObject({ status: 'unavailable' });
  const capturedAt = Date.now();
  const recovered = { serverId: setup.serverId, outcome: 'unchanged',
    checkedAt: new Date(capturedAt).toISOString(),
    expiresAt: new Date(capturedAt + 300_000).toISOString(),
    schemaDigest: policy.catalogue.schemaDigest };
  const success = envelope('test', subject, 'mcp.catalogue_checked', recovered);
  await setup.nats.seed([success]);
  await setup.project();
}

async function unchangedCatalogueKeepsConsent() {
  const fixture = await connectedFixture();
  await recoverCatalogue(fixture);
  expect(await fixture.selection()).toMatchObject({ status: 'verified' });
  await expire(fixture, 60);
  await fixture.refresh('alice', fixture.setup.serverId);
  expect(await fixture.selection()).toMatchObject({ status: 'verified', generation: 2 });
  await controls(fixture, { expiresIn: 3600, refuseRefresh: true });
  await fixture.refresh('alice', fixture.setup.serverId);
  expect(await fixture.selection()).toMatchObject({ status: 'unavailable' });
  await controls(fixture, { expiresIn: 3600, refuseRefresh: false });
  const replacement = await connect(fixture);
  expect(await fixture.selection()).toMatchObject({ status: 'verified',
    profileId: replacement.profileId });
}
it('keeps consent, refresh and reconnect after an unchanged catalogue recovers',
  unchangedCatalogueKeepsConsent, 120_000);

async function changedToolPolicyStillRefuses() {
  const fixture = await connectedFixture();
  await recoverCatalogue(fixture);
  const { setup } = fixture;
  const policy = await readToolPolicy(setup.nats.store, 'test', setup.serverId);
  function quoteTool(tool: (typeof policy.tools)[number]) {
    return tool.name === 'read_fixture_quote';
  }
  const tool = policy.tools.find(quoteTool);
  if (!tool) throw new Error('Missing quote tool');
  const command = { commandId: randomUUID(), expectedSequence: policy.sequence,
    connectionId: policy.connectionId, toolName: tool.name, toolRevision: tool.revision,
    mode: 'block' };
  await setToolPolicy(setup.nats.store, setup.binding, 'admin', setup.serverId, command);
  await expire(fixture);
  await fixture.refresh('alice', setup.serverId);
  expect(fixture.provider.refreshes()).toBe(0);
  expect(await fixture.selection()).toMatchObject({ status: 'unavailable' });
  const consentCommand = { profileId: randomUUID(), changeRef: randomUUID() };
  const consent = await fixture.app.inject({ method: 'POST',
    url: `/api/my/tools/${setup.serverId}/oauth/consent`, headers: fixture.headers,
    payload: consentCommand });
  expect(consent.statusCode).toBe(409);
  expect(fixture.provider.exchanges()).toBe(1);
}
it('refuses old OAuth settings after a real tool-policy edit despite catalogue recovery',
  changedToolPolicyStillRefuses, 120_000);

async function competingRefreshes() {
  const fixture = await connectedFixture();
  await expire(fixture, 120);
  const otherProcess = personalOAuthRefresh(fixture.settings);
  const first = fixture.refresh('alice', fixture.setup.serverId);
  const second = otherProcess('alice', fixture.setup.serverId);
  await Promise.all([first, second]);
  expect(fixture.provider.refreshes()).toBe(1);
  expect(await fixture.selection()).toMatchObject({ status: 'verified', generation: 2 });
  const before = await fixture.profile();
  await otherProcess('alice', fixture.setup.serverId);
  expect((await fixture.profile()).sequence).toBe(before.sequence);
  await expire(fixture);
  await otherProcess('alice', fixture.setup.serverId);
  expect(await fixture.selection()).toMatchObject({ status: 'verified', generation: 3 });
  expect(fixture.provider.refreshes()).toBe(2);
}
it('joins competing refreshes without replacing the newer generation', competingRefreshes, 120_000);

async function refusedRefreshReconnects() {
  const fixture = await connectedFixture();
  // Refuse a refresh while the old access token still has time left.
  await controls(fixture, { expiresIn: 3600, refuseRefresh: true });
  await fixture.refresh('alice', fixture.setup.serverId);
  expect(await fixture.selection()).toMatchObject({ status: 'unavailable' });
  expect(fixture.provider.refreshes()).toBe(1);
  const attention = await fixture.app.inject({ url: '/api/my/tools', headers: fixture.headers });
  expect(attention.statusCode, attention.body).toBe(200);
  expect(attention.json()).toMatchObject({ rows: [{ reconnect: true, status: 'needs_account' }] });
  await fixture.refresh('alice', fixture.setup.serverId);
  expect(fixture.provider.refreshes()).toBe(1);
  await controls(fixture, { expiresIn: 3600, refuseRefresh: false });
  const replacement = await connect(fixture);
  expect(replacement.profileId).not.toBe(fixture.connection.profileId);
  expect(await fixture.selection()).toMatchObject({ status: 'verified' });
  const connected = await fixture.app.inject({ url: '/api/my/tools', headers: fixture.headers });
  expect(connected.json()).toMatchObject({ rows: [{ connected: true, status: 'ready' }] });
  expect(connected.body).not.toContain('reconnect');
}
it('keeps a refused refresh unavailable and accepts fresh consent', refusedRefreshReconnects, 120_000);

async function revokedConnectionReconnects() {
  const fixture = await connectedFixture();
  const { setup, options, connection } = fixture;
  const reference = { serverId: setup.serverId, profileId: connection.profileId };
  const profile = await readOwnConnectionProfile(options.store, options.binding, 'alice', reference);
  if (!profile || profile.generation === null)
    throw new Error('The connected OAuth profile needs an active generation');
  const saved = await fixture.profile();
  if (!saved.data)
    throw new Error('The connected OAuth profile needs a saved activation');
  const command = { ...reference, userId: 'alice', connectionId: saved.data.activation.connectionId,
    changeRef: randomUUID(), expectedSequence: profile.profileRevision,
    expectedGeneration: profile.generation };
  await revokePersonalOAuth(options.store, options.binding, 'alice', command, setup.db);
  await fixture.refresh('alice', setup.serverId);
  expect(fixture.provider.refreshes()).toBe(0);
  expect(await fixture.selection()).toMatchObject({ status: 'unavailable' });
  const attention = await fixture.app.inject({ url: '/api/my/tools', headers: fixture.headers });
  expect(attention.json()).toMatchObject({ rows: [{ reconnect: true }] });
  await controls(fixture, { expiresIn: 3600, refuseRefresh: false });
  await connect(fixture);
  expect(await fixture.selection()).toMatchObject({ status: 'verified' });
}
it('does not refresh a revoked account and permits new consent', revokedConnectionReconnects, 120_000);

async function consecutiveConsentsSelectLatest() {
  const fixture = await connectedFixture();
  await controls(fixture, { expiresIn: 3600, refuseRefresh: false });
  for (let index = 0; index < 3; index++) {
    const connection = await connect(fixture);
    expect(await fixture.selection()).toMatchObject({ status: 'verified',
      profileId: connection.profileId });
  }
  expect(fixture.provider.exchanges()).toBe(4);
}
it('selects the latest account across four consecutive consent callbacks',
  consecutiveConsentsSelectLatest, 120_000);

async function refusesRemovedAccess() {
  const fixture = await connectedFixture();
  await expire(fixture);
  await fixture.setup.grant('alice', 'member', 'revoke');
  const refreshing = fixture.refresh('alice', fixture.setup.serverId);
  await expect(refreshing).rejects.toThrow();
  expect(fixture.provider.refreshes()).toBe(0);
  expect((await fixture.profile()).refreshAttempt).toBeUndefined();
}
it('checks the current tool grant before reading or sending refresh material',
  refusesRemovedAccess, 120_000);

async function refusesCustodyFailure() {
  const fixture = await connectedFixture();
  await expire(fixture);
  const canary = 'private-custody-failure-canary';
  const failure = new Error(canary);
  const unavailable = vi.spyOn(fixture.settings.custody, 'hasRefreshMaterial');
  unavailable.mockRejectedValue(failure);
  function restoreCustody() {
    unavailable.mockRestore();
  }
  onTestFinished(restoreCustody);
  await fixture.refresh('alice', fixture.setup.serverId);
  expect(fixture.provider.refreshes()).toBe(0);
  expect((await fixture.profile()).refreshAttempt).toBeUndefined();
  expect(await fixture.selection()).toMatchObject({ status: 'unavailable' });
  const response = await fixture.app.inject({ url: '/api/my/tools', headers: fixture.headers });
  // Keep the confirmed consent status during a storage outage; calls still refuse expired access.
  expect(response.json()).toMatchObject({ rows: [{ connected: true }] });
  expect(response.body + fixture.logs.join('')).not.toContain(canary);
}
it('keeps an expired account unavailable when private storage fails without exposing its error',
  refusesCustodyFailure, 120_000);

async function skipsChangedChoice() {
  const fixture = await connectedFixture();
  const selected = await fixture.selection();
  expect(selected.status).toBe('verified');
  if (selected.status !== 'verified') throw new Error('Missing selected account');
  const profile = await fixture.profile();
  const command = { action: 'select', serverId: fixture.setup.serverId,
    connectionId: profile.data!.activation.connectionId, profileId: selected.profileId,
    profileRevision: selected.profileRevision, expectedSequence: selected.sequence,
    allowedAssistantIds: [], changeRef: randomUUID() };
  async function lock<Result>(name: string, work: (db: Db) => Promise<Result>) {
    await changeConnectionSelection(fixture.options.store, fixture.options.binding, 'alice',
      command, { loadConfiguration: fixture.settings.loadConfiguration });
    return fixture.setup.db.lock(name, work);
  }
  const settings = { ...fixture.settings, db: { lock } };
  const refresh = personalOAuthRefresh(settings);
  await refresh('alice', fixture.setup.serverId);
  expect(fixture.provider.refreshes()).toBe(0);
  expect((await fixture.profile()).sequence).toBe(profile.sequence);
  expect(await fixture.selection()).toMatchObject({ allowedAssistantIds: [] });
}
it('does not refresh an earlier choice after assistant consent changes while waiting for the lock',
  skipsChangedChoice, 120_000);

async function accessOnlyAccountNeedsReconnectAfterExpiry() {
  const fixture = await connectedFixture(false);
  expect(await fixture.selection()).toMatchObject({ status: 'verified' });
  expect((await fixture.profile()).data?.activation).toMatchObject({ refreshable: false });
  const before = await fixture.app.inject({ url: '/api/my/tools', headers: fixture.headers });
  expect(myToolsSchema.parse(before.json())).toMatchObject({
    rows: [{ status: 'ready', connected: true }],
  });
  await expire(fixture);
  await fixture.refresh('alice', fixture.setup.serverId);
  expect(fixture.provider.refreshes()).toBe(0);
  expect((await fixture.profile()).refreshAttempt).toBeUndefined();
  const expired = await fixture.app.inject({ url: '/api/my/tools', headers: fixture.headers });
  expect(myToolsSchema.parse(expired.json())).toMatchObject({
    rows: [{ status: 'needs_account', reconnect: true }],
  });
  const replacement = await connect(fixture);
  expect(await fixture.selection()).toMatchObject({ status: 'verified',
    profileId: replacement.profileId });
  const restored = await fixture.app.inject({ url: '/api/my/tools', headers: fixture.headers });
  expect(myToolsSchema.parse(restored.json())).toMatchObject({
    rows: [{ status: 'ready', connected: true }],
  });
}
it('offers Reconnect after an access-only consent expires and restores use after consent',
  accessOnlyAccountNeedsReconnectAfterExpiry, 120_000);

async function releasesDatabaseBeforeProviderCall() {
  let heldConnections = 0;
  let connectionsAtProvider: number | undefined;
  function beforeRefresh() {
    connectionsAtProvider = heldConnections;
    return Promise.resolve();
  }
  const fixture = await connectedFixture(true, beforeRefresh);
  await expire(fixture);
  async function lock<Result>(name: string, work: (db: Db) => Promise<Result>) {
    async function trackConnection(locked: Db) {
      heldConnections += 1;
      try {
        return await work(locked);
      } finally {
        heldConnections -= 1;
      }
    }
    return fixture.setup.db.lock(name, trackConnection);
  }
  const settings = { ...fixture.settings, db: { lock } };
  const refresh = personalOAuthRefresh(settings);
  await refresh('alice', fixture.setup.serverId);
  expect(connectionsAtProvider).toBe(0);
  expect(await fixture.selection()).toMatchObject({ status: 'verified', generation: 2 });
}
it('releases every database connection before waiting for the OAuth provider',
  releasesDatabaseBeforeProviderCall, 120_000);

async function revocationDuringProviderReplyPreventsReplacement() {
  async function revokeDuringReply() {
    const command = { userId: 'alice', serverId: fixture.setup.serverId,
      connectionId: original.data!.activation.connectionId, profileId: fixture.connection.profileId,
      changeRef: randomUUID(), expectedSequence: original.sequence,
      expectedGeneration: original.data!.activation.generation };
    const result = await revokePersonalOAuth(fixture.options.store, fixture.options.binding,
      'alice', command, fixture.setup.db);
    expect(result.status).toBe('revoked');
  }
  const fixture = await connectedFixture(true, revokeDuringReply);
  const original = await fixture.profile();
  await expire(fixture);
  await fixture.refresh('alice', fixture.setup.serverId);
  expect(fixture.provider.refreshes()).toBe(1);
  expect(await fixture.selection()).toMatchObject({ status: 'unavailable' });
  const state = await fixture.profile();
  expect(state.status).toBe('unavailable');
  expect(state.data).toBeUndefined();
}
it('does not restore a profile revoked while the OAuth provider replies',
  revocationDuringProviderReplyPreventsReplacement, 120_000);
