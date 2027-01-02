/** @file Record consent for a synthetic member against a reviewed test tool server. */
import { writeFile } from 'node:fs/promises';
import { memberAuthorisation } from '@opencrane/authz/members';
import type { StoredEvent } from '@opencrane/event-store/contract';
import { history } from '@opencrane/event-store/event-history';
import { createEventStore } from '@opencrane/event-store/jetstream';
import { envelope } from '@opencrane/event-store/model-event';
import type { EventPayload } from '@opencrane/events-definitions/types';
import { sha256HexOfJson } from '@opencrane/events-digest';
import { savedEventFields } from '@opencrane/events-envelope/testing';
import { losslessJson } from '@opencrane/events-json';
import type { mcpServerDiscoveredDataSchema } from '@opencrane/events-tools-catalogue';
import type { mcpServerReviewedDataSchema } from '@opencrane/events-tools-catalogue/review';
import { toolReviewDigest, catalogueDigest } from '@opencrane/events-tools-revisions';
import type { Db } from '@opencrane/projections/db';
import { pgDb } from '@opencrane/projections-database/postgres';
import { connectionCustodyFromFile } from '@opencrane/secrets/connection-custody-file';
import { startPersonalOAuth } from '@opencrane/tools-accounts-oauth-start';
import { claimPersonalOAuthCallback } from '@opencrane/tools-accounts-oauth-start/callback';
import { toolPolicyFromRows } from '@opencrane/tools-review/choices';
import { fixture, keyring } from './custody.ts';
import { nextCandidate, events, consentBinding, storage } from './runtime.ts';

type Catalogue = ReturnType<typeof mcpServerDiscoveredDataSchema.parse>;
type Review = ReturnType<typeof mcpServerReviewedDataSchema.parse>;

/** Describe a reviewed personal connection using independent wire examples. */
const ConsentWire = {
  DefaultServer: 'server-a',
  Object: 'object',
  Read: 'Read data',
  ReadTool: 'data.read',
  Ask: 'ask',
  Block: 'block',
  Personal: 'personal',
  Remote: 'remote',
  Human: 'human',
  Member: 'member',
  Started: 'started',
  AdminBlock: 'admin_disabled',
} as const;

/** Match the recorded events that can invalidate a consent or a renewal. */
export const ConsentEvent = {
  /** Bind the reviewed tool choices to the latest policy revision. */
  Reviewed: 'mcp.server_reviewed',
  /** Find the saved permission for one provider exchange. */
  Claimed: 'connection.oauth_exchange_claimed',
  /** End the membership that gave this account access. */
  Removed: 'member.removed',
  /** Record an administrator blocking this personal connection. */
  Disabled: 'connection.disabled',
  /** Withdraw the tool server while a worker is waiting. */
  Unpublished: 'mcp.server_unpublished',
  /** Record the member disconnecting their saved profile. */
  Revoked: 'connection.revoked',
  /** Start a membership with a fresh revision. */
  Joined: 'member.joined',
} as const;

/** Apply one access change while an account operation is in progress. */
export const ConsentChange = {
  /** Use another client identifier for the same provider. */
  Configuration: 'configuration',
  /** Block the whole connection through the admin settings. */
  Disable: 'disabled',
  /** Withdraw the reviewed tools from use. */
  Policy: 'policy',
  /** Disconnect the active profile only. */
  Profile: 'profile',
  /** Remove the member and add them again with a new revision. */
  Rejoin: 'rejoined',
} as const;

/** Create reviewed tool history and the matching provider configuration. */
export function oauthFixture(withTools = false, serverId: string = ConsentWire.DefaultServer)
{
  const context = { siloId: 'silo-a', userId: 'member-a', serverId,
    connectionId: 'install-a', profileId: 'profile-a', changeRef: 'consent-a',
    sessionDigest: 'b'.repeat(64), expectedSequence: 0 };
  const locator = 'https://tools.example.test/mcp';
  const configuration = { serverId: context.serverId, connectionId: context.connectionId,
    endpointDigest: sha256HexOfJson(locator), policyRevision: 4,
    tokenEndpoint: 'https://mcp.example.test/token',
    revocationEndpoint: 'https://mcp.example.test/revoke',
    issuer: 'https://identity.example.test/', consentEndpoint: 'https://identity.example.test/consent',
    redirectUri: 'https://app.example.test/api/my/tools/oauth/callback', clientId: 'fixture',
    protocolScopes: ['openid'], toolScopes: { 'data.read': ['read'], 'data.write': ['write'] } };
  const tools: NonNullable<Catalogue['tools']> = [];
  const choices: Review['tools'] = [];
  if (withTools) {
    for (const name of [ConsentWire.ReadTool, 'data.write']) {
      const definition = JSON.stringify({ name, inputSchema: { type: ConsentWire.Object } });
      const review = { action: ConsentWire.Read, consequence: 'Returns data', targetArgument: 'id',
        fields: ['id'], stepUp: false };
      const tool = { name, revision: losslessJson(definition).digest, definition,
        reviewed: false, costCents: 0, review };
      tools.push(tool);
      const mode = name === ConsentWire.ReadTool ? ConsentWire.Ask : ConsentWire.Block;
      choices.push({ name, revision: tool.revision, reviewDigest: toolReviewDigest(tool), mode });
    }
  }
  const checkedAt = Date.now();
  const catalogue = { serverId: context.serverId, connectionId: context.connectionId,
    accountMode: ConsentWire.Personal, tools, toolCount: tools.length, schemaDigest: catalogueDigest(tools),
    checkedAt: new Date(checkedAt).toISOString(),
    expiresAt: new Date(checkedAt + 300_000).toISOString() };
  const entries = [
    ['mcp.server_registered', { serverId: context.serverId, kind: ConsentWire.Remote, locator,
      registeredBy: 'admin' }],
    ['mcp.server_discovered', catalogue],
    [ConsentEvent.Reviewed, { serverId: context.serverId, connectionId: context.connectionId,
      accountMode: ConsentWire.Personal, catalogueDigest: catalogue.schemaDigest, policyRevision: 2,
      reviewedBy: 'admin', tools: choices }],
    ['mcp.server_published', { serverId: context.serverId, publishedBy: 'admin' }],
  ] as const;
  const rows: StoredEvent[] = [];
  for (const [type, data] of entries) {
    const event = envelope(context.siloId, `mcp-${context.serverId}`, type, data);
    event.principal = { kind: ConsentWire.Human, id: 'admin' };
    rows.push({ event, sequence: rows.length + 1 });
  }
  return { context, configuration, rows };
}

type IdentityVerification = { algorithm: 'RS256'; publicKey: string };

/** Register an active member and a reviewed provider for one new account. */
export async function consentStartFixture(identityVerification?: IdentityVerification)
{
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
  const joined = envelope('test', `member-${userId}`, ConsentEvent.Joined, {
    memberId: userId, role: ConsentWire.Member, email: `${userId}@example.test`, displayName: userId,
  });
  await events.seed([joined]);
  const membership = memberAuthorisation(consentBinding);
  await membership.handler.handle(joined, pgDb(storage.queue));
  const memberRevision = await events.store.head(joined.subject);
  for (const row of input.rows) {
    row.event.silo = 'test';
    if (row.event.type === ConsentEvent.Reviewed) {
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
  /** Read the current fixture configuration, including changes made while waiting. */
  function loadConfiguration()
  {
    return Promise.resolve(configuration);
  }
  const loader = { loadConfiguration };
  const database = pgDb(storage.queue);
  /** Use the real profile lock on the test database. */
  function waitForLock<Result>(name: string, work: (db: Db) => Promise<Result>)
  {
    return database.lock!(name, work);
  }
  const db = { ...database, lock: waitForLock };
  const custody = store.restart();
  /** Record the personal sign-in request under the current member session. */
  function start(raw = command)
  {
    return startPersonalOAuth(events.store, consentBinding, session, custody,
      raw, loader.loadConfiguration, db);
  }
  const subject = `connection-${userId}-${serverId}-${context.profileId}`;
  return { store, configuration, session, command, start, subject, custody, loader };
}

/** Return a valid browser callback and the private journal needed after restart. */
export async function callbackFixture(identityVerification?: IdentityVerification)
{
  const test = await consentStartFixture(identityVerification);
  const started = await test.start();
  if (started.status !== ConsentWire.Started) {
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
  /** Replay the browser return with an optional fresh event client. */
  async function callback(raw = input, restarted = false)
  {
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
  /** Read only the recorded claims for this account. */
  async function claims()
  {
    const rows = await history(events.store, test.subject, 'test');
    /** Identify a consent claim by its recorded event name. */
    function isClaim(row: StoredEvent)
    {
      return row.event.type === ConsentEvent.Claimed;
    }
    return rows.filter(isClaim);
  }
  return { ...test, input, callback, claims, started };
}

/** Invalidate one permission or configuration while an account operation waits. */
export async function changeConsentAccess(test: Pick<Awaited<ReturnType<typeof consentStartFixture>>,
  'session' | 'command' | 'subject' | 'configuration'>,
  change: string)
{
  const userId = test.session.userId;
  const serverId = test.command.serverId;
  if (change === ConsentChange.Configuration) {
    test.configuration.clientId = 'changed';
    return;
  }
  let subject = `member-${userId}`;
  let type: string = ConsentEvent.Removed;
  let data: EventPayload = { memberId: userId, removedBy: 'admin' };
  if (change === ConsentChange.Disable) {
    subject = `connection-control-${userId}-${serverId}`;
    type = ConsentEvent.Disabled;
    data = { userId, serverId, profile: 'old-profile', disabledBy: 'admin',
      expectedSequence: 0, reason: ConsentWire.AdminBlock };
  }
  if (change === ConsentChange.Policy) {
    subject = `mcp-${serverId}`;
    type = ConsentEvent.Unpublished;
    data = { serverId, unpublishedBy: 'admin' };
  }
  if (change === ConsentChange.Profile) {
    subject = test.subject;
    type = ConsentEvent.Revoked;
    data = { userId, serverId, profile: test.command.profileId, revokedBy: userId };
  }
  await events.seed([envelope('test', subject, type, data)]);
  if (change === ConsentChange.Rejoin) {
    const joined = envelope('test', subject, ConsentEvent.Joined, {
      memberId: userId, role: ConsentWire.Member, email: `${userId}@example.test`, displayName: userId,
    });
    await events.seed([joined]);
    const membership = memberAuthorisation(consentBinding);
    await membership.handler.handle(joined, pgDb(storage.queue));
  }
}
