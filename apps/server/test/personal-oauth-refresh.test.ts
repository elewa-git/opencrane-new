import { randomUUID } from 'node:crypto';
import { expect, it } from 'vitest';
import { history, foldConnection, readConnectionSelection, personalOAuthRefresh,
  readOwnConnectionProfile, revokePersonalOAuth } from '@opencrane/models';
import { startConsent, providerDecision } from './support/oauth-consent.ts';
import { personalOAuthFixture } from './support/personal-oauth.ts';
import { turnToolReaders } from '../src/chat/turn-tool-readers.ts';

async function connectedFixture() {
  const fixture = await personalOAuthFixture();
  await controls(fixture, { expiresIn: 2, refuseRefresh: false });
  const connection = await connect(fixture);
  const { options, setup } = fixture;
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
  expect(reply.statusCode, reply.body).toBe(302);
  return consent;
}
async function expire(fixture: Awaited<ReturnType<typeof connectedFixture>>) {
  const state = await fixture.profile();
  const activation = state.data?.activation;
  expect(activation?.reason).toBe('oauth_confirmed');
  if (activation?.reason !== 'oauth_confirmed') throw new Error('Missing OAuth account');
  async function expired() {
    expect(Date.now()).toBeGreaterThanOrEqual(activation.account.expiresAt);
  }
  await expect.poll(expired, { timeout: 4000 }).toBeUndefined();
  await controls(fixture, { expiresIn: 3600, refuseRefresh: false });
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

async function competingRefreshes() {
  const fixture = await connectedFixture();
  await expire(fixture);
  const otherProcess = personalOAuthRefresh(fixture.settings);
  const first = fixture.refresh('alice', fixture.setup.serverId);
  const second = otherProcess('alice', fixture.setup.serverId);
  await Promise.all([first, second]);
  expect(fixture.provider.refreshes()).toBe(1);
  expect(await fixture.selection()).toMatchObject({ status: 'verified', generation: 2 });
  const before = await fixture.profile();
  await otherProcess('alice', fixture.setup.serverId);
  expect((await fixture.profile()).sequence).toBe(before.sequence);
}
it('joins competing refreshes without replacing the newer generation', competingRefreshes, 120_000);

async function refusedRefreshReconnects() {
  const fixture = await connectedFixture();
  // Refuse a refresh while the old access token still has time left.
  await controls(fixture, { expiresIn: 3600, refuseRefresh: true });
  await fixture.refresh('alice', fixture.setup.serverId);
  expect(await fixture.selection()).toMatchObject({ status: 'unavailable' });
  expect(fixture.provider.refreshes()).toBe(1);
  await fixture.refresh('alice', fixture.setup.serverId);
  expect(fixture.provider.refreshes()).toBe(1);
  await controls(fixture, { expiresIn: 3600, refuseRefresh: false });
  const replacement = await connect(fixture);
  expect(replacement.profileId).not.toBe(fixture.connection.profileId);
  expect(await fixture.selection()).toMatchObject({ status: 'verified' });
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
  await controls(fixture, { expiresIn: 3600, refuseRefresh: false });
  await connect(fixture);
  expect(await fixture.selection()).toMatchObject({ status: 'verified' });
}
it('does not refresh a revoked account and permits new consent', revokedConnectionReconnects, 120_000);
