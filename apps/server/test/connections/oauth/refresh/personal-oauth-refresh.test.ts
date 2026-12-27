/** @file Check when a member’s personal OAuth account can refresh or must reconnect. */

import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { expect, it, onTestFinished, vi } from 'vitest';

import { connectMcpCatalogue } from '@opencrane/projections/postgres';
import { connectionProfiles } from '@opencrane/projections-connections-profiles';
import type { Db } from '@opencrane/projections/db';
import { myToolsSchema } from '@opencrane/protocol/personal-connections';
import * as stages from '@opencrane/secrets/connection-stage-lock';
import { readOwnConnectionProfile } from '@opencrane/tools-accounts/own-profile';
import { personalOAuthRefresh } from '@opencrane/tools-accounts/oauth/refresh';
import { renewalStore } from '@opencrane/tools-accounts/personal/setup';
import { revokePersonalOAuth } from '@opencrane/tools-accounts/oauth/revoke';
import { foldConnection } from '@opencrane/tools-credentials-history/personal';
import {
  readConnectionSelection,
  changeConnectionSelection,
} from '@opencrane/models/connection-selection';
import { readToolPolicy } from '@opencrane/tools-review/choices';
import { setToolPolicy } from '@opencrane/tools-review/policy';
import { envelope } from '@opencrane/event-store/model-event';
import { history } from '@opencrane/event-store/event-history';
import { turnToolReaders } from '@opencrane/tools-offers/turn-readers';

import { registerMyTools } from '../../../../src/integrations/access/my-tools.ts';
import { startConsent, providerDecision } from '../../../support/connections/oauth-consent.ts';
import { personalOAuthFixture } from '../../../support/connections/personal-oauth.ts';
import { AccountCommand, AccountHint, AccountReview } from '../../account-examples.ts';
import { ActorId } from '../../../conversations/examples.ts';

const confirmed = 'oauth_confirmed';
const verified = 'verified';
const ready = 'ready';
const needsRefresh = 'refresh_required';
const failedCheck = 'failed';
const catalogueUnavailable = 'catalogue_watch_unavailable';
const unchanged = 'unchanged';
const quoteReader = 'read_fixture_quote';
const expiryMarginMs = 100;
const refreshTimeoutMs = 120_000;

/** Start a linked account and expose its saved choice and refresh operation. */
async function connectedFixture(refreshable = true, beforeRefresh?: () => Promise<void>)
{
  const fixture = await personalOAuthFixture(undefined, beforeRefresh);
  const { options, setup } = fixture;
  await connectionProfiles.create(setup.db);
  await setup.project();
  const catalogue = connectMcpCatalogue(setup.databaseUrl!);
  onTestFinished(catalogue.close);
  registerMyTools(fixture.app, fixture.config, options, catalogue);
  await controls(fixture, { expiresIn: 60, refuseRefresh: false, refreshable });
  const connection = await connect(fixture);
  const settings = { store: renewalStore(options.store), binding: options.binding,
    ...options.personalOAuth, loadConfiguration: options.loadOAuthConfiguration };
  const refresh = personalOAuthRefresh(settings);

  /** Read which profile the member can use for the next tool call. */
  async function selection()
  {
    return readConnectionSelection(setup.nats.store, setup.binding, ActorId.Alice, setup.serverId,
      { loadConfiguration: options.loadOAuthConfiguration });
  }

  /** Read the saved profile and its latest credential generation. */
  async function profile()
  {
    const rows = await history(setup.nats.store,
      `connection-alice-${setup.serverId}-${connection.profileId}`, 'test',
      performance.now() + 10_000);
    return foldConnection(rows);
  }
  return { ...fixture, connection, refresh, selection, profile, settings };
}

type Fixture = Awaited<ReturnType<typeof personalOAuthFixture>>;

/** Set how the test provider handles the next consent or refresh. */
async function controls(fixture: Fixture, payload: object)
{
  const response = await fixture.provider.app.inject({ method: 'POST', url: '/controls', payload });
  assert.equal(response.statusCode, 200, response.body);
}

/** Complete consent and return the account selected by the member. */
async function connect(fixture: Fixture)
{
  const consent = await startConsent(fixture, fixture.sessionCookie);
  const callback = await providerDecision(fixture, consent.consentUrl, 'allow');
  const reply = await fixture.app.inject({ url: callback, headers: { cookie: consent.cookie } });
  assert.equal(reply.statusCode, 302, reply.body + JSON.stringify(fixture.logs));
  return consent;
}

/** Advance the test clock just past expiry of the saved activation. */
async function expire(fixture: Awaited<ReturnType<typeof connectedFixture>>, expiresIn = 3600)
{
  const state = await fixture.profile();
  const activation = state.data?.activation;
  assert.equal(activation?.reason, confirmed);
  if (activation?.reason !== confirmed)
    throw new Error('Missing OAuth account');
  const clock = vi.spyOn(Date, 'now');
  clock.mockReturnValue(activation.account.expiresAt + expiryMarginMs);

  /** Return time to normal after exercising the expired account. */
  function restoreClock()
  {
    clock.mockRestore();
  }
  onTestFinished(restoreClock);
  await controls(fixture, { expiresIn, refuseRefresh: false });
}

/** Refresh an expired account once and keep the new credential private. */
async function refreshesAtTurnStart()
{
  const fixture = await connectedFixture();
  await expire(fixture);
  const selectionCheck = expect(await fixture.selection());
  selectionCheck.toMatchObject({ status: AccountHint.Unavailable });
  const readers = turnToolReaders({ silo: 'test', store: fixture.options.store,
    binding: fixture.options.binding, loadOAuthConfiguration: fixture.options.loadOAuthConfiguration,
    preparePersonalOAuth: fixture.refresh });
  // Read through the same entry point that prepares a chat turn's selected accounts.
  await readers.readSelection(ActorId.Alice, fixture.setup.serverId, 'assistant');
  const updatedSelection = expect(await fixture.selection());
  updatedSelection.toMatchObject({ status: verified, generation: 2 });
  assert.equal(fixture.provider.refreshes(), 1);
  await fixture.refresh(ActorId.Alice, fixture.setup.serverId);
  assert.equal(fixture.provider.refreshes(), 1);
  const state = await fixture.profile();
  assert.equal(state.refreshAttempt, undefined);
  const publicText = JSON.stringify({ state, logs: fixture.logs });
  for (const material of fixture.provider.materials()) {
    const publicTextCheck = expect(publicText);
    publicTextCheck.not.toContain(material);
  }
}
it('refreshes an expired selected account before preparing the chat turn',
  refreshesAtTurnStart, refreshTimeoutMs);

/** Keep ordinary expiry distinct from a request for new consent. */
async function expiryNeedsNoAttention()
{
  const fixture = await connectedFixture();
  await expire(fixture);
  const before = await fixture.profile();
  const selectionCheck = expect(await fixture.selection());
  selectionCheck.toMatchObject({ status: AccountHint.Unavailable });
  const status = await fixture.app.inject({ url: '/api/my/tools', headers: fixture.headers });
  const tools = myToolsSchema.parse(status.json());
  const toolsCheck = expect(tools);
  toolsCheck.toMatchObject({ rows: [{ status: ready, connected: true }] });
  const responseCheck = expect(tools.rows[0]);
  responseCheck.not.toHaveProperty('reconnect');
  const readOptions = { loadConfiguration: fixture.options.loadOAuthConfiguration,
    includeExpiredOAuth: true };
  const selection = await readConnectionSelection(fixture.options.store, fixture.options.binding,
    ActorId.Alice, fixture.setup.serverId, readOptions);
  const updatedSelection = expect(selection);
  updatedSelection.toMatchObject({ status: needsRefresh });
  assert.equal(fixture.provider.refreshes(), 0);
  assert.equal((await fixture.profile()).sequence, before.sequence);
}
it('keeps a renewable expired account connected without refreshing from a status read',
  expiryNeedsNoAttention, refreshTimeoutMs);

/** Restore the saved catalogue after an interrupted installation check. */
async function recoverCatalogue(fixture: Awaited<ReturnType<typeof connectedFixture>>)
{
  const { setup } = fixture;
  const policy = await readToolPolicy(setup.nats.store, 'test', setup.serverId);
  if (!policy.catalogue)
    throw new Error('Missing catalogue');
  const subject = `mcp-${setup.serverId}`;
  const checkedAt = new Date(Date.now()).toISOString();
  const failed = { serverId: setup.serverId, outcome: failedCheck, checkedAt,
    reason: catalogueUnavailable };
  const failure = envelope('test', subject, 'mcp.catalogue_checked', failed);
  await setup.nats.seed([failure]);
  const selectionCheck = expect(await fixture.selection());
  selectionCheck.toMatchObject({ status: AccountHint.Unavailable });
  const capturedAt = Date.now();
  const recovered = { serverId: setup.serverId, outcome: unchanged,
    checkedAt: new Date(capturedAt).toISOString(),
    expiresAt: new Date(capturedAt + 300_000).toISOString(),
    schemaDigest: policy.catalogue.schemaDigest };
  const success = envelope('test', subject, 'mcp.catalogue_checked', recovered);
  await setup.nats.seed([success]);
  await setup.project();
}

/** Keep a member’s consent when the recovered tools are unchanged. */
async function unchangedCatalogueKeepsConsent()
{
  const fixture = await connectedFixture();
  await recoverCatalogue(fixture);
  const selectionCheck = expect(await fixture.selection());
  selectionCheck.toMatchObject({ status: verified });
  await expire(fixture, 60);
  await fixture.refresh(ActorId.Alice, fixture.setup.serverId);
  const updatedSelection = expect(await fixture.selection());
  updatedSelection.toMatchObject({ status: verified, generation: 2 });
  await controls(fixture, { expiresIn: 3600, refuseRefresh: true });
  await fixture.refresh(ActorId.Alice, fixture.setup.serverId);
  const failedRefresh = expect(await fixture.selection());
  failedRefresh.toMatchObject({ status: AccountHint.Unavailable });
  await controls(fixture, { expiresIn: 3600, refuseRefresh: false });
  const replacement = await connect(fixture);
  const reconnected = expect(await fixture.selection());
  reconnected.toMatchObject({ status: verified,
    profileId: replacement.profileId });
}
it('keeps consent, refresh and reconnect after an unchanged catalogue recovers',
  unchangedCatalogueKeepsConsent, refreshTimeoutMs);

/** Honour a new tool restriction even for an already linked account. */
async function changedToolPolicyStillRefuses()
{
  const fixture = await connectedFixture();
  await recoverCatalogue(fixture);
  const { setup } = fixture;
  const policy = await readToolPolicy(setup.nats.store, 'test', setup.serverId);

  /** Select the reviewed quote reader whose policy changes during the test. */
  function quoteTool(tool: (typeof policy.tools)[number])
  {
    return tool.name === quoteReader;
  }
  const tool = policy.tools.find(quoteTool);
  if (!tool)
    throw new Error('Missing quote tool');
  assert.ok(policy.connectionId);
  const command = { commandId: randomUUID(), expectedSequence: policy.sequence,
    connectionId: policy.connectionId, toolName: tool.name, toolRevision: tool.revision,
    mode: AccountReview.Block };
  await setToolPolicy(setup.nats.store, setup.binding, 'admin', setup.serverId, command);
  await expire(fixture);
  await fixture.refresh(ActorId.Alice, setup.serverId);
  assert.equal(fixture.provider.refreshes(), 0);
  const selectionCheck = expect(await fixture.selection());
  selectionCheck.toMatchObject({ status: AccountHint.Unavailable });
  const consentCommand = { profileId: randomUUID(), changeRef: randomUUID() };
  const consent = await fixture.app.inject({ method: 'POST',
    url: `/api/my/tools/${setup.serverId}/oauth/consent`, headers: fixture.headers,
    payload: consentCommand });
  assert.equal(consent.statusCode, 409);
  assert.equal(fixture.provider.exchanges(), 1);
}
it('refuses old OAuth settings after a real tool-policy edit despite catalogue recovery',
  changedToolPolicyStillRefuses, refreshTimeoutMs);

/** Let only one refresh replace the selected credential generation. */
async function competingRefreshes()
{
  const fixture = await connectedFixture();
  await expire(fixture, 120);
  const otherProcess = personalOAuthRefresh(fixture.settings);
  const first = fixture.refresh(ActorId.Alice, fixture.setup.serverId);
  const second = otherProcess(ActorId.Alice, fixture.setup.serverId);
  await Promise.all([first, second]);
  assert.equal(fixture.provider.refreshes(), 1);
  const selectionCheck = expect(await fixture.selection());
  selectionCheck.toMatchObject({ status: verified, generation: 2 });
  const before = await fixture.profile();
  await otherProcess(ActorId.Alice, fixture.setup.serverId);
  assert.equal((await fixture.profile()).sequence, before.sequence);
  await expire(fixture);
  await otherProcess(ActorId.Alice, fixture.setup.serverId);
  const updatedSelection = expect(await fixture.selection());
  updatedSelection.toMatchObject({ status: verified, generation: 3 });
  assert.equal(fixture.provider.refreshes(), 2);
}
it('joins competing refreshes without replacing the newer generation', competingRefreshes, refreshTimeoutMs);

/** Offer new consent when the provider refuses to refresh. */
async function refusedRefreshReconnects()
{
  const fixture = await connectedFixture();
  // Refuse a refresh while the old access token still has time left.
  await controls(fixture, { expiresIn: 3600, refuseRefresh: true });
  await fixture.refresh(ActorId.Alice, fixture.setup.serverId);
  const selectionCheck = expect(await fixture.selection());
  selectionCheck.toMatchObject({ status: AccountHint.Unavailable });
  assert.equal(fixture.provider.refreshes(), 1);
  const attention = await fixture.app.inject({ url: '/api/my/tools', headers: fixture.headers });
  assert.equal(attention.statusCode, 200, attention.body);
  const jsonCheck = expect(attention.json());
  jsonCheck.toMatchObject({ rows: [{ reconnect: true, status: AccountHint.NeedsAccount }] });
  await fixture.refresh(ActorId.Alice, fixture.setup.serverId);
  assert.equal(fixture.provider.refreshes(), 1);
  await controls(fixture, { expiresIn: 3600, refuseRefresh: false });
  const replacement = await connect(fixture);
  assert.notEqual(replacement.profileId, fixture.connection.profileId);
  const updatedSelection = expect(await fixture.selection());
  updatedSelection.toMatchObject({ status: verified });
  const connected = await fixture.app.inject({ url: '/api/my/tools', headers: fixture.headers });
  const connectedTools = expect(connected.json());
  connectedTools.toMatchObject({ rows: [{ connected: true, status: ready }] });
  const bodyCheck = expect(connected.body);
  bodyCheck.not.toContain('reconnect');
}
it('keeps a refused refresh unavailable and accepts fresh consent', refusedRefreshReconnects, refreshTimeoutMs);

/** Protect a revoked account from refresh until the member consents again. */
async function revokedConnectionReconnects()
{
  const fixture = await connectedFixture();
  const { setup, options, connection } = fixture;
  const reference = { serverId: setup.serverId, profileId: connection.profileId };
  const profile = await readOwnConnectionProfile(options.store, options.binding, ActorId.Alice, reference);
  if (!profile || profile.generation === null)
    throw new Error('The connected OAuth profile needs an active generation');
  const saved = await fixture.profile();
  if (!saved.data)
    throw new Error('The connected OAuth profile needs a saved activation');
  const command = { ...reference, userId: ActorId.Alice, connectionId: saved.data.activation.connectionId,
    changeRef: randomUUID(), expectedSequence: profile.profileRevision,
    expectedGeneration: profile.generation };
  await revokePersonalOAuth(options.store, options.binding, ActorId.Alice, command, setup.db);
  await fixture.refresh(ActorId.Alice, setup.serverId);
  assert.equal(fixture.provider.refreshes(), 0);
  const selectionCheck = expect(await fixture.selection());
  selectionCheck.toMatchObject({ status: AccountHint.Unavailable });
  const attention = await fixture.app.inject({ url: '/api/my/tools', headers: fixture.headers });
  const jsonCheck = expect(attention.json());
  jsonCheck.toMatchObject({ rows: [{ reconnect: true }] });
  await controls(fixture, { expiresIn: 3600, refuseRefresh: false });
  await connect(fixture);
  const updatedSelection = expect(await fixture.selection());
  updatedSelection.toMatchObject({ status: verified });
}
it('does not refresh a revoked account and permits new consent', revokedConnectionReconnects, refreshTimeoutMs);

/** Keep only the profile selected by the latest successful consent. */
async function consecutiveConsentsSelectLatest()
{
  const fixture = await connectedFixture();
  await controls(fixture, { expiresIn: 3600, refuseRefresh: false });
  for (let index = 0; index < 3; index++) {
    const connection = await connect(fixture);
    const selectionCheck = expect(await fixture.selection());
    selectionCheck.toMatchObject({ status: verified,
      profileId: connection.profileId });
  }
  assert.equal(fixture.provider.exchanges(), 4);
}
it('selects the latest account across four consecutive consent callbacks',
  consecutiveConsentsSelectLatest, refreshTimeoutMs);

/** Check that a member removed during refresh cannot use the provider. */
async function refusesRemovedAccess()
{
  const fixture = await connectedFixture();
  await expire(fixture);
  await fixture.setup.grant(ActorId.Alice, 'member', 'revoke');
  const refreshing = fixture.refresh(ActorId.Alice, fixture.setup.serverId);
  await assert.rejects(refreshing);
  assert.equal(fixture.provider.refreshes(), 0);
  assert.equal((await fixture.profile()).refreshAttempt, undefined);
}
it('checks the current tool grant before reading or sending refresh material',
  refusesRemovedAccess, refreshTimeoutMs);

/** Keep a credential store outage separate from a missing account. */
async function refusesCustodyFailure()
{
  const fixture = await connectedFixture();
  await expire(fixture);
  const canary = 'private-custody-failure-canary';
  const failure = new Error(canary);
  const unavailable = vi.spyOn(fixture.settings.custody, 'hasRefreshMaterial');
  unavailable.mockRejectedValue(failure);

  /** Restore the real credential check after simulating an outage. */
  function restoreCustody()
  {
    unavailable.mockRestore();
  }
  onTestFinished(restoreCustody);
  const refresh = personalOAuthRefresh(fixture.settings);
  await refresh(ActorId.Alice, fixture.setup.serverId);
  assert.equal(fixture.provider.refreshes(), 0);
  assert.equal((await fixture.profile()).refreshAttempt, undefined);
  const selectionCheck = expect(await fixture.selection());
  selectionCheck.toMatchObject({ status: AccountHint.Unavailable });
  const response = await fixture.app.inject({ url: '/api/my/tools', headers: fixture.headers });
  // Keep the confirmed consent status during a storage outage; calls still refuse expired access.
  const jsonCheck = expect(response.json());
  jsonCheck.toMatchObject({ rows: [{ connected: true }] });
  const joinCheck = expect(response.body + fixture.logs.join(''));
  joinCheck.not.toContain(canary);
}
it('keeps an expired account unavailable when private storage fails without exposing its error',
  refusesCustodyFailure, refreshTimeoutMs);

/** Leave a different profile alone after the member changes selection. */
async function skipsChangedChoice()
{
  const fixture = await connectedFixture();
  const selected = await fixture.selection();
  assert.equal(selected.status, verified);
  if (selected.status !== verified)
    throw new Error('Missing selected account');
  const profile = await fixture.profile();
  const command = { action: AccountCommand.Select, serverId: fixture.setup.serverId,
    connectionId: profile.data!.activation.connectionId, profileId: selected.profileId,
    profileRevision: selected.profileRevision, expectedSequence: selected.sequence,
    allowedAssistantIds: [], changeRef: randomUUID() };

  /** Observe the profile lock while preserving the database operation. */
  async function lock<Result>(name: string, work: (db: Db) => Promise<Result>)
  {
    await changeConnectionSelection(fixture.options.store, fixture.options.binding, ActorId.Alice,
      command, { loadConfiguration: fixture.settings.loadConfiguration });
    return fixture.setup.db.lock(name, work);
  }
  const settings = { ...fixture.settings, db: { lock } };
  const refresh = personalOAuthRefresh(settings);
  await refresh(ActorId.Alice, fixture.setup.serverId);
  assert.equal(fixture.provider.refreshes(), 0);
  assert.equal((await fixture.profile()).sequence, profile.sequence);
  const selectionCheck = expect(await fixture.selection());
  selectionCheck.toMatchObject({ allowedAssistantIds: [] });
}
it('does not refresh an earlier choice after assistant consent changes while waiting for the lock',
  skipsChangedChoice, refreshTimeoutMs);

/** Offer new consent when an access token expires without a refresh token. */
async function accessOnlyAccountNeedsReconnectAfterExpiry()
{
  const fixture = await connectedFixture(false);
  const selectionCheck = expect(await fixture.selection());
  selectionCheck.toMatchObject({ status: verified });
  const responseCheck = expect((await fixture.profile()).data?.activation);
  responseCheck.toMatchObject({ refreshable: false });
  const before = await fixture.app.inject({ url: '/api/my/tools', headers: fixture.headers });
  const parseCheck = expect(myToolsSchema.parse(before.json()));
  parseCheck.toMatchObject({
    rows: [{ status: ready, connected: true }],
  });
  await expire(fixture);
  await fixture.refresh(ActorId.Alice, fixture.setup.serverId);
  assert.equal(fixture.provider.refreshes(), 0);
  assert.equal((await fixture.profile()).refreshAttempt, undefined);
  const expired = await fixture.app.inject({ url: '/api/my/tools', headers: fixture.headers });
  const expiredTools = expect(myToolsSchema.parse(expired.json()));
  expiredTools.toMatchObject({
    rows: [{ status: AccountHint.NeedsAccount, reconnect: true }],
  });
  const replacement = await connect(fixture);
  const updatedSelection = expect(await fixture.selection());
  updatedSelection.toMatchObject({ status: verified,
    profileId: replacement.profileId });
  const restored = await fixture.app.inject({ url: '/api/my/tools', headers: fixture.headers });
  const restoredTools = expect(myToolsSchema.parse(restored.json()));
  restoredTools.toMatchObject({
    rows: [{ status: ready, connected: true }],
  });
}
it('offers Reconnect after an access-only consent expires and restores use after consent',
  accessOnlyAccountNeedsReconnectAfterExpiry, refreshTimeoutMs);

/** Release the database connection before waiting for the provider. */
async function releasesDatabaseBeforeProviderCall()
{
  let heldConnections = 0;
  let connectionsAtProvider: number | undefined;

  /** Check that the refresh does not retain a database connection. */
  function beforeRefresh()
  {
    connectionsAtProvider = heldConnections;
    return Promise.resolve();
  }
  const fixture = await connectedFixture(true, beforeRefresh);
  await expire(fixture);

  /** Observe the profile lock while preserving the database operation. */
  async function lock<Result>(name: string, work: (db: Db) => Promise<Result>)
  {

    /** Track when the database operation finishes, including failure. */
    async function trackConnection(locked: Db)
    {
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
  await refresh(ActorId.Alice, fixture.setup.serverId);
  assert.equal(connectionsAtProvider, 0);
  const selectionCheck = expect(await fixture.selection());
  selectionCheck.toMatchObject({ status: verified, generation: 2 });
}
it('releases every database connection before waiting for the OAuth provider',
  releasesDatabaseBeforeProviderCall, refreshTimeoutMs);

/** Reject a late refresh when consent ends before the provider replies. */
async function revocationDuringProviderReplyPreventsReplacement()
{

  /** Revoke the member’s selected profile before returning the new credential. */
  async function revokeDuringReply()
  {
    const command = { userId: ActorId.Alice, serverId: fixture.setup.serverId,
      connectionId: original.data!.activation.connectionId, profileId: fixture.connection.profileId,
      changeRef: randomUUID(), expectedSequence: original.sequence,
      expectedGeneration: original.data!.activation.generation };
    const result = await revokePersonalOAuth(fixture.options.store, fixture.options.binding,
      ActorId.Alice, command, fixture.setup.db);
    assert.equal(result.status, 'revoked');
  }
  const fixture = await connectedFixture(true, revokeDuringReply);
  const original = await fixture.profile();
  await expire(fixture);
  await fixture.refresh(ActorId.Alice, fixture.setup.serverId);
  assert.equal(fixture.provider.refreshes(), 1);
  const selectionCheck = expect(await fixture.selection());
  selectionCheck.toMatchObject({ status: AccountHint.Unavailable });
  const state = await fixture.profile();
  assert.equal(state.status, AccountHint.Unavailable);
  assert.equal(state.data, undefined);
}
it('does not restore a profile revoked while the OAuth provider replies',
  revocationDuringProviderReplyPreventsReplacement, refreshTimeoutMs);

/** Record which operations the factory takes without observing arguments or token replies. */
async function renewalServices()
{
  const fixture = await connectedFixture();
  await expire(fixture);
  const store = fixture.settings.custody;
  const selected: string[] = [];

  /** Keep the real store as receiver for each method while tracking the initial selection. */
  function observe<Operation extends keyof typeof store>(name: Operation)
  {
    const method = store[name];
    assert.ok(!Object.hasOwn(store, name));

    /** Report the requested method without invoking it. */
    function select()
    {
      selected.push(name);
      return method;
    }
    const descriptor = { configurable: true, get: select };
    Object.defineProperty(store, name, descriptor);
  }

  const allowed = [
    'claimSend', 'hasRefreshMaterial', 'readAttempt', 'readRefreshMaterial',
    'readRevocationMaterial', 'recover', 'retire', 'stage',
  ] as const;
  const methods = [...allowed, 'readAccessMaterial', 'prepareAttempt', 'remove'] as const;
  const locks = vi.spyOn(stages, 'withConnectionStage');
  try
  {
    for (const name of methods)
      observe(name);
    const refresh = personalOAuthRefresh(fixture.settings);
    selected.sort();
    assert.deepEqual(selected, allowed);
    await refresh(ActorId.Alice, fixture.setup.serverId);
    assert.equal(fixture.provider.refreshes(), 1);
    assert.ok(locks.mock.calls.length > 0);
    for (const [database] of locks.mock.calls)
      assert.deepEqual(Object.keys(database), ['lock']);
  }
  finally
  {
    locks.mockRestore();
    for (const name of methods)
      Reflect.deleteProperty(store, name);
  }
}
it('limits the renewal worker to the required store operations and a lock',
  renewalServices, refreshTimeoutMs);
