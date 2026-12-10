import { randomUUID } from 'node:crypto';
import { expect, it, onTestFinished, vi } from 'vitest';
import { connectMcpCatalogue, connectionProfiles, type Db } from '@opencrane/projections';
import { myToolsSchema } from '@opencrane/protocol';
import { registerMyTools } from '../src/integrations/my-tools.ts';
import { history, foldConnection, readConnectionSelection, personalOAuthRefresh,
  readOwnConnectionProfile, revokePersonalOAuth, changeConnectionSelection } from '@opencrane/models';
import { startConsent, providerDecision } from './support/oauth-consent.ts';
import { personalOAuthFixture } from './support/personal-oauth.ts';
import { turnToolReaders } from '../src/chat/turn-tool-readers.ts';

async function connectedFixture() {
  const fixture = await personalOAuthFixture();
  const { options, setup } = fixture;
  await connectionProfiles.create(setup.db);
  await setup.project();
  const catalogue = connectMcpCatalogue(setup.databaseUrl!);
  onTestFinished(catalogue.close);
  registerMyTools(fixture.app, fixture.config, options, catalogue);
  await controls(fixture, { expiresIn: 60, refuseRefresh: false });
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
  const command = { ...reference, userId: 'alice', connectionId: (await fixture.profile())
    .data!.activation.connectionId, changeRef: randomUUID(), expectedSequence: profile!.profileRevision,
    expectedGeneration: profile!.generation };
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
