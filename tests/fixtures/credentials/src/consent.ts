/** @file Record consent for a synthetic member against a reviewed test tool server. */
import { createHash } from 'node:crypto';
import { writeFile } from 'node:fs/promises';
import { memberAuthorisation } from '@opencrane/authz/members';
import type { StoredEvent } from '@opencrane/event-store/contract';
import { history } from '@opencrane/event-store/event-history';
import { createEventStore } from '@opencrane/event-store/jetstream';
import { envelope } from '@opencrane/event-store/model-event';
import type { EventPayload } from '@opencrane/events-definitions/types';
import { savedEventFields } from '@opencrane/events-envelope/testing';
import { losslessJson } from '@opencrane/events-json';
import { toolReviewDigest, catalogueDigest } from '@opencrane/events-tools-revisions';
import type { Db } from '@opencrane/projections/db';
import { pgDb } from '@opencrane/projections/postgres';
import { connectionCustodyFromFile } from '@opencrane/secrets/connection-custody-file';
import {
  startPersonalOAuth,
  claimPersonalOAuthCallback,
} from '@opencrane/tools-accounts/testing/consent';
import { toolPolicyFromRows } from '@opencrane/tools-review/choices';
import { fixture, keyring } from './custody.ts';
import { nextCandidate, events, consentBinding, storage } from './runtime.ts';

export function oauthFixture(withTools = false, serverId = 'server-a') {
  const context = { siloId: 'silo-a', userId: 'member-a', serverId,
    connectionId: 'install-a', profileId: 'profile-a', changeRef: 'consent-a',
    sessionDigest: 'b'.repeat(64), expectedSequence: 0 };
  const locator = 'https://tools.example.test/mcp';
  const endpointHash = createHash('sha256');
  endpointHash.update(JSON.stringify(locator));
  const configuration = { serverId: context.serverId, connectionId: context.connectionId,
    endpointDigest: endpointHash.digest('hex'), policyRevision: 4,
    tokenEndpoint: 'https://mcp.example.test/token',
    revocationEndpoint: 'https://mcp.example.test/revoke',
    issuer: 'https://identity.example.test/', consentEndpoint: 'https://identity.example.test/consent',
    redirectUri: 'https://app.example.test/api/my/tools/oauth/callback', clientId: 'fixture',
    protocolScopes: ['openid'], toolScopes: { 'data.read': ['read'], 'data.write': ['write'] } };
  const tools = [];
  const choices = [];
  if (withTools) {
    for (const name of ['data.read', 'data.write']) {
      const definition = JSON.stringify({ name, inputSchema: { type: 'object' } });
      const review = { action: 'Read data', consequence: 'Returns data', targetArgument: 'id',
        fields: ['id'], stepUp: false };
      const tool = { name, revision: losslessJson(definition).digest, definition,
        reviewed: false, costCents: 0, review };
      tools.push(tool);
      const mode = name === 'data.read' ? 'ask' : 'block';
      choices.push({ name, revision: tool.revision, reviewDigest: toolReviewDigest(tool), mode });
    }
  }
  const checkedAt = Date.now();
  const catalogue = { serverId: context.serverId, connectionId: context.connectionId,
    accountMode: 'personal', tools, toolCount: tools.length, schemaDigest: catalogueDigest(tools),
    checkedAt: new Date(checkedAt).toISOString(),
    expiresAt: new Date(checkedAt + 300_000).toISOString() };
  const entries = [
    ['mcp.server_registered', { serverId: context.serverId, kind: 'remote', locator,
      registeredBy: 'admin' }],
    ['mcp.server_discovered', catalogue],
    ['mcp.server_reviewed', { serverId: context.serverId, connectionId: context.connectionId,
      accountMode: 'personal', catalogueDigest: catalogue.schemaDigest, policyRevision: 2,
      reviewedBy: 'admin', tools: choices }],
    ['mcp.server_published', { serverId: context.serverId, publishedBy: 'admin' }],
  ] as const;
  const rows: StoredEvent[] = [];
  for (const [type, data] of entries) {
    const event = envelope(context.siloId, `mcp-${context.serverId}`, type, data);
    event.principal = { kind: 'human', id: 'admin' };
    rows.push({ event, sequence: rows.length + 1 });
  }
  return { context, configuration, rows };
}

export type IdentityVerification = { algorithm: 'RS256'; publicKey: string };

export async function consentStartFixture(identityVerification?: IdentityVerification) {
  const store = await fixture();
  const candidateNumber = nextCandidate();
  const userId = `consent${candidateNumber}`;
  const serverId = `consent-server-${candidateNumber}`;
  // Keep each case's server history independent of earlier consent tests.
  const input = oauthFixture(true, serverId);
  const configuration: typeof input.configuration & {
    identityVerification?: IdentityVerification;
  } = { ...input.configuration };
  if (identityVerification) {
    configuration.identityVerification = identityVerification;
  }
  const context = { ...input.context, siloId: 'test', userId };
  const joined = envelope('test', `member-${userId}`, 'member.joined', {
    memberId: userId, role: 'member', email: `${userId}@example.test`, displayName: userId,
  });
  await events.seed([joined]);
  await memberAuthorisation(consentBinding).handler.handle(joined, pgDb(storage.queue));
  const memberRevision = await events.store.head(joined.subject);
  for (const row of input.rows) {
    row.event.silo = 'test';
    if (row.event.type === 'mcp.server_reviewed') {
      const data = savedEventFields.parse(row.event.data);
      row.event.data = { ...data, policyRevision: await events.store.head(row.event.subject) };
    }
    await events.seed([row.event]);
  }
  const rows = await history(events.store, `mcp-${serverId}`, 'test');
  configuration.policyRevision = toolPolicyFromRows(rows).policyRevision;
  const session = { siloId: 'test', userId, sessionDigest: context.sessionDigest, memberRevision };
  const command = { userId, serverId: context.serverId, connectionId: context.connectionId,
    profileId: context.profileId, changeRef: context.changeRef, expectedSequence: 0 };
  function loadConfiguration() {
    return Promise.resolve(configuration);
  }
  const loader = { loadConfiguration };
  const database = pgDb(storage.queue);
  function waitForLock<Result>(name: string, work: (db: Db) => Promise<Result>) {
    return database.lock!(name, work);
  }
  const db = { ...database, lock: waitForLock };
  const custody = store.restart();
  function start(raw = command) {
    return startPersonalOAuth(events.store, consentBinding, session, custody,
      raw, loader.loadConfiguration, db);
  }
  const subject = `connection-${userId}-${serverId}-${context.profileId}`;
  return { store, configuration, session, command, start, subject, custody, loader };
}

export async function callbackFixture(identityVerification?: IdentityVerification) {
  const test = await consentStartFixture(identityVerification);
  const started = await test.start();
  if (started.status !== 'started') {
    throw new Error('Fixture consent failed');
  }
  const url = new URL(started.consentUrl);
  const parameters = new URLSearchParams({ state: url.searchParams.get('state')!,
    code: 'private-callback-canary', iss: test.configuration.issuer });
  const input = { ...test.command, redirectUri: test.configuration.redirectUri, parameters };
  const config = { apiUrl: test.store.apiUrl, namespace: 'custody',
    journalDirectory: test.store.directory, currentKeyId: 'fixture',
    keys: { fixture: keyring.keys.fixture.toString('base64') } };
  const filename = `${test.store.directory}/callback-config.json`;
  await writeFile(filename, JSON.stringify(config), { mode: 0o600 });
  async function callback(raw = input, restarted = false) {
    const custody = await connectionCustodyFromFile(filename);
    if (!custody) {
      throw new Error('Fixture custody failed');
    }
    let store = events.store;
    if (restarted) {
      store = await createEventStore(events.connection);
    }
    return claimPersonalOAuthCallback(store, consentBinding, test.session,
      custody, raw, test.loader.loadConfiguration, pgDb(storage.queue));
  }
  async function claims() {
    const rows = await history(events.store, test.subject, 'test');
    function isClaim(row: StoredEvent) {
      return row.event.type === 'connection.oauth_exchange_claimed';
    }
    return rows.filter(isClaim);
  }
  return { ...test, input, callback, claims, started };
}

export async function changeConsentAccess(test: Pick<Awaited<ReturnType<typeof consentStartFixture>>,
  'session' | 'command' | 'subject' | 'configuration'>,
  change: string) {
  const userId = test.session.userId;
  const serverId = test.command.serverId;
  if (change === 'configuration') {
    test.configuration.clientId = 'changed';
    return;
  }
  let subject = `member-${userId}`;
  let type = 'member.removed';
  let data: EventPayload = { memberId: userId, removedBy: 'admin' };
  if (change === 'disabled') {
    subject = `connection-control-${userId}-${serverId}`;
    type = 'connection.disabled';
    data = { userId, serverId, profile: 'old-profile', disabledBy: 'admin',
      expectedSequence: 0, reason: 'admin_disabled' };
  }
  if (change === 'policy') {
    subject = `mcp-${serverId}`;
    type = 'mcp.server_unpublished';
    data = { serverId, unpublishedBy: 'admin' };
  }
  if (change === 'profile') {
    subject = test.subject;
    type = 'connection.revoked';
    data = { userId, serverId, profile: test.command.profileId, revokedBy: userId };
  }
  await events.seed([envelope('test', subject, type, data)]);
  if (change === 'rejoined') {
    const joined = envelope('test', subject, 'member.joined', {
      memberId: userId, role: 'member', email: `${userId}@example.test`, displayName: userId,
    });
    await events.seed([joined]);
    await memberAuthorisation(consentBinding).handler.handle(joined, pgDb(storage.queue));
  }
}
