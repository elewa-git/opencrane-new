/** @file Verify the integration view against saved facts and current permissions. */

import assert from 'node:assert/strict';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import https from 'node:https';

import type { EventPayload } from '@opencrane/events-definitions/types';
import { encodeSession } from '@opencrane/auth/session';
import { createStore } from '@opencrane/authz/client';
import { grantStream, memberAuthorisation } from '@opencrane/authz/members';
import { databases, openfga } from '@opencrane/authz/testing';
import { event, natsFixture } from '@opencrane/event-store/testing';
import { catalogueDigest, toolReviewDigest } from '@opencrane/events-tools-revisions';
import { losslessJson } from '@opencrane/events-json';
import { prepareGatewayConfiguration } from '@opencrane/models/gateway-generation';
import { readToolPolicy } from '@opencrane/tools-review/choices';
import { publishToolPolicy, reviewToolPolicy } from '@opencrane/tools-review/policy';
import { createLogger } from '@opencrane/observability';
import { groups } from '@opencrane/projections/groups';
import { members } from '@opencrane/projections/members';
import { modelAccess } from '@opencrane/projections/model-access';
import { mcpCatalogue } from '@opencrane/projections/mcp-catalogue';
import { pgDb } from '@opencrane/projections/postgres';
import { ProjectionRunner } from '@opencrane/projections/runner';
import { integrationFactsSchema } from '@opencrane/protocol/integrations';
import { testAuthConfig } from '@opencrane/auth/testing/fixtures';

import { buildServer } from '../../../src/server.ts';
import {
  AccessRole, ActorId, SharedEvent, WorkStatus, MessageField, GrantResource,
  AssistantKind, SessionFrame,
} from '../../conversations/examples.ts';
import { IntegrationExample } from './support/examples.ts';
import { readFailure } from './support/access-replies.ts';

const config = testAuthConfig({ expectedOrgId: IntegrationExample.Organisation });
const logger = createLogger('facts-test', { level: 'silent' });
const projections = [members, groups, modelAccess, mcpCatalogue];
const subject = grantStream(GrantResource.ToolServer, IntegrationExample.Server);
let nats: Awaited<ReturnType<typeof natsFixture>>;
let fga: Awaited<ReturnType<typeof openfga>>;
let dbs: Awaited<ReturnType<typeof databases>>;
let app: ReturnType<typeof buildServer>;
let auth: ReturnType<typeof memberAuthorisation>;
let database: ReturnType<typeof pgDb>;
let runner: ProjectionRunner;
let counter = 0;
let logs = '';
function writeLog(line: string)
{
  logs += line;
}
const logDestination = { write: writeLog };

/** Save the next fixture record and optionally apply it to the permission service. */
async function append(stream: string, type: string, data: EventPayload,
  silo: string = IntegrationExample.Silo, apply = true)
{
  const record = { ...event(`facts-${++counter}`, stream, type), silo, data,
    time: new Date().toISOString(), principal: { kind: MessageField.Human, id: ActorId.Owner } };
  const expectedSequence = await nats.store.head(stream);
  const command = { event: record, expectedSequence };
  assert.equal((await nats.store.append(command)).status, WorkStatus.Appended);
  if (apply && silo === IntegrationExample.Silo && auth.handler.eventTypes.includes(type)) {
    await auth.handler.handle(record, database);
  }
  return record;
}

/** Advance the local read models to the saved grant position. */
async function project()
{
  for (const projection of projections) {
    await runner.run(projection);
  }
}

/** Use the test session subject as the member identifier. */
function memberId(_silo: string, _issuer: string, sub: string)
{
  return Promise.resolve(sub);
}

/** Prepare the administrator whose membership is checked by the route. */
async function joinAdmin()
{
  await append(IntegrationExample.AdminStream, SharedEvent.MemberJoined, { memberId: AccessRole.Admin,
    role: AccessRole.Admin,
    email: 'admin@example.test', displayName: AccessRole.Admin, invitationId: 'invite-admin' });
}

/** Start a local event store, permission service and database for the HTTP routes. */
async function initialise()
{
  nats = await natsFixture();
  fga = await openfga();
  dbs = await databases();
  database = pgDb(dbs.queue);
  const binding = await createStore(fga.apiUrl, IntegrationExample.Silo);
  auth = memberAuthorisation(binding);
  runner = new ProjectionRunner(database, nats.reader, logger);
  for (const projection of projections) {
    await runner.initialise(projection);
  }
  await append(IntegrationExample.OwnerStream, SharedEvent.MemberJoined, { memberId: ActorId.Owner,
    role: ActorId.Owner,
    email: 'owner@example.test', displayName: ActorId.Owner, invitationId: 'invite-owner' });
  await joinAdmin();
  for (const serverId of [IntegrationExample.Server, IntegrationExample.Foreign]) {
    const silo = serverId === IntegrationExample.Foreign ? IntegrationExample.Foreign : IntegrationExample.Silo;
    await append(`mcp-${serverId}`, IntegrationExample.Registered, { serverId,
      kind: IntegrationExample.Remote,
      locator: 'https://fixture.example.test/PRIVATE-CANARY', registeredBy: ActorId.Owner }, silo);
  }
  await project();
  function unusedCatalogue(): never
  {
    throw new Error('Unexpected catalogue call');
  }
  const catalogue = { rows: unusedCatalogue, tools: unusedCatalogue };
  const integrations = { silo: IntegrationExample.Silo, store: nats.store, modelDb: database,
    binding, feed: { memberId }, catalogue };
  vi.stubEnv('LOG_LEVEL', 'info');
  app = buildServer(config, { integrations, logDestination });
  vi.unstubAllEnvs();
}

/** Release the Server and all disposable services after the final case. */
async function close()
{
  await app?.close();
  await dbs?.close();
  await fga?.close();
  await nats?.close();
}
beforeAll(initialise, 120_000);
afterAll(close);

/** Read the selected integration as the signed-in member. */
function get(serverId: string = IntegrationExample.Server, actor: string = ActorId.Owner)
{
  const session = { sub: actor, orgId: IntegrationExample.Organisation, roles: [],
    authTime: 1790856000, exp: 2000000000 };
  const headers = { cookie: `${config.cookieName}=${encodeSession(config, session)}` };
  return app.inject({ url: `/api/org/integrations/${serverId}/facts`, headers });
}

/** Check that the integration reply contains no private configuration. */
async function facts()
{
  const response = await get();
  assert.equal(response.statusCode, 200, response.body);
  assert.equal(response.headers['cache-control'], 'no-store');
  assert.doesNotMatch(response.body, /PRIVATE-CANARY|definition|locator|displayName/u);
  return integrationFactsSchema.parse(response.json());
}

/** Save a catalogue review before publishing the integration. */
async function reviewedPublication()
{
  const definition = '{"name":"read","description":"PRIVATE-CANARY","inputSchema":{"type":"object"}}';
  const revision = losslessJson(definition).digest;
  const tool = { name: 'read', definition, reviewed: false, costCents: 0, revision };
  const tools = [tool];
  const schemaDigest = catalogueDigest(tools);
  const captured = Date.now();
  const publicationSetup = { serverId: IntegrationExample.Server, toolCount: 1,
    connectionId: 'installed-fixture', accountMode: IntegrationExample.NoAccount, tools, schemaDigest,
    checkedAt: new Date(captured).toISOString(), expiresAt: new Date(captured + 300_000).toISOString() };
  await append(IntegrationExample.ServerStream, 'mcp.server_discovered', publicationSetup);
  const policy = await readToolPolicy(nats.store, IntegrationExample.Silo, IntegrationExample.Server);
  const review = { commandId: 'review', expectedSequence: policy.sequence,
    policyRevision: policy.policyRevision, catalogueDigest: schemaDigest,
    connectionId: 'installed-fixture', accountMode: IntegrationExample.NoAccount,
    tools: [{ name: 'read', revision: tool.revision, reviewDigest: toolReviewDigest(tool),
      mode: IntegrationExample.Block }] };
  assert.equal((await reviewToolPolicy(nats.store, auth.binding, ActorId.Owner,
    IntegrationExample.Server, review)).status, WorkStatus.Appended);
  const reviewed = await readToolPolicy(nats.store, IntegrationExample.Silo, IntegrationExample.Server);
  await project();
  const factsCheck = expect(await facts());
  factsCheck.toMatchObject({ availability: { reviewRevision: reviewed.reviewRevision,
    publication: { status: IntegrationExample.Disabled } } });
  assert.ok(reviewed.reviewRevision);
  const publication = { commandId: 'publish', expectedSequence: reviewed.sequence,
    reviewRevision: reviewed.reviewRevision };
  assert.equal((await publishToolPolicy(nats.store, auth.binding, ActorId.Owner,
    IntegrationExample.Server, publication)).status, WorkStatus.Appended);
  await project();
  const factsCheckAgain = expect(await facts());
  factsCheckAgain.toMatchObject({ connected: { status: IntegrationExample.NotRequired },
    availability: { publication: { status: IntegrationExample.Applying } } });
  const record = await prepareGatewayConfiguration(nats.store, IntegrationExample.Silo,
    IntegrationExample.Server, 'publish');
  const observation = { generation: record.generation, recordDigest: record.recordDigest,
    configDigest: 'a'.repeat(64), processRef: '00000000-0000-4000-8000-000000000001',
    observedAt: new Date().toISOString() };
  await append('gateway-config-acme', 'gateway.configuration_observed',
    { ...observation, outcome: IntegrationExample.Loaded });
  await append(IntegrationExample.ServerStream, 'mcp.configuration_observed', { ...observation,
    serverId: IntegrationExample.Server, changeRef: 'publish',
      fragmentDigest: record.members[0]!.fragmentDigest,
    sourceSequence: record.members[0]!.sourceSequence, reviewRevision: reviewed.reviewRevision });
  return { record, observation };
}

/** Compare the separate registration, review and publication records across replay. */
async function distinctSavedFacts()
{
  const factsCheck = expect(await facts());
  factsCheck.toMatchObject({ installed: { status: IntegrationExample.Installed },
    connected: { status: IntegrationExample.Unconfirmed }, allowedFor: { grantTotal: 0, complete: true },
    availability: { status: IntegrationExample.Unavailable, reason: IntegrationExample.NeedsAssistant,
      publication: { status: IntegrationExample.Disabled } } });
  const { record, observation } = await reviewedPublication();
  const grant = await append(subject, SharedEvent.GrantGiven, { resourceType: GrantResource.ToolServer,
    resourceId: IntegrationExample.Server, granteeKind: AccessRole.Member, granteeId: ActorId.Owner,
      grantedBy: ActorId.Owner },
  IntegrationExample.Silo, false);
  const factsCheckAgain = expect(await facts());
  factsCheckAgain.toMatchObject({ allowedFor: { complete: false, grantTotal: null } });
  await project();
  const initialAccess = expect(await facts());
  initialAccess.toMatchObject({ allowedFor: { iam: IntegrationExample.Applying, grantTotal: 1 },
    availability: { status: IntegrationExample.Unavailable, policy: 'current',
      publication: { status: SessionFrame.Ready } } });
  await auth.handler.handle(grant, database);
  const before = await facts();
  const beforeCheck = expect(before);
  beforeCheck.toMatchObject({ allowedFor: { iam: 'current', complete: true },
    availability: { status: IntegrationExample.Unavailable } });
  const position = await nats.store.head();
  for (const projection of projections) {
    await runner.rebuild(projection);
  }
  const after = await facts();
  const comparison = { ...after, loadedAt: before.loadedAt };
  const comparisonCheck = expect(comparison);
  comparisonCheck.toEqual(before);
  assert.notEqual(after.loadedAt, before.loadedAt);
  assert.equal(await nats.store.head(), position);
  const wrongGenerationObservation = { ...observation, outcome: IntegrationExample.Loaded,
    generation: record.generation + 1 };
  await append('gateway-config-acme', 'gateway.configuration_observed', wrongGenerationObservation);
  await project();
  const published = expect(await facts());
  published.toMatchObject({ availability: { publication: { status: IntegrationExample.Applying } } });
  await append('gateway-config-acme', 'gateway.configuration_observed',
    { ...observation, outcome: IntegrationExample.Loaded });
  await project();
}
it('separates real registration, review, publication and bounded grant receipts through replay',
  distinctSavedFacts, 120_000);

/** Withhold availability when the saved observation has expired. */
async function staleEvidence()
{
  const factsCheck = expect(await facts());
  factsCheck.toMatchObject({ availability: { policy: 'current',
    publication: { status: SessionFrame.Ready } } });
  const clock = vi.spyOn(Date, 'now');
  clock.mockReturnValue(Date.now() + 7200_000);
  try {
    const factsCheck = expect(await facts());
    factsCheck.toMatchObject({ availability: { policy: IntegrationExample.Unavailable,
      publication: { status: IntegrationExample.Unconfirmed } } });
  } finally {
    clock.mockRestore();
  }
  await append(IntegrationExample.ServerStream, IntegrationExample.Unpublished,
    { serverId: IntegrationExample.Server, unpublishedBy: ActorId.Owner });
  // Leave the catalogue projection behind the withdrawal deliberately.
  const factsCheckAgain = expect(await facts());
  factsCheckAgain.toMatchObject({ availability: { policy: IntegrationExample.Unavailable,
    publication: { status: IntegrationExample.Unconfirmed } } });
}
it('does not revive expired or withdrawn policy from old publication evidence', staleEvidence);

/** Delay an access read while the administrator loses permission. */
async function heldRead(change: string)
{
  await joinAdmin();
  const query = database.query.bind(database);
  let held = false;
  database.query = async function hold<Arguments extends Parameters<typeof query>>(
    ...parameters: Arguments
  )
  {
    if (!held) {
      held = true;
      if (change === IntegrationExample.Removed) {
        await append(IntegrationExample.AdminStream, IntegrationExample.MemberRemoved,
          { memberId: AccessRole.Admin, removedBy: ActorId.Owner }, IntegrationExample.Silo, false);
      } else if (change === IntegrationExample.Demoted) {
        await append(IntegrationExample.AdminStream, SharedEvent.MemberRoleChanged,
          { memberId: AccessRole.Admin, previousRole: AccessRole.Admin, newRole: AccessRole.Member,
            changedBy: ActorId.Owner }, IntegrationExample.Silo, false);
      }
    }
    return query(parameters[0], parameters[1]);
  };
  try {
    const response = await get(IntegrationExample.Server, AccessRole.Admin);
    assert.equal(held, true);
    assert.equal(response.statusCode, 403);
    const jsonCheck = expect(readFailure(response));
    jsonCheck.toEqual({ status: SessionFrame.Refused });
  } finally {
    database.query = query;
    await joinAdmin();
  }
}
it.each([IntegrationExample.Removed, IntegrationExample.Demoted])('hides all facts when admin is %s during a held read', heldRead);

/** Verify that a rejected request exposes no private evidence. */
async function refusedAndSafe()
{
  const missing = await get('missing');
  const foreign = await get(IntegrationExample.Foreign);
  assert.equal(missing.statusCode, 404);
  assert.equal(foreign.body, missing.body);
  const query = database.query.bind(database);
  database.query = function fail()
  {
    return Promise.reject(new Error('PRIVATE-CANARY'));
  };
  try {
    const response = await get();
    assert.equal(response.statusCode, 503);
    const jsonCheck = expect(readFailure(response));
    jsonCheck.toEqual({ status: IntegrationExample.Unavailable });
    const logsCheck = expect(logs);
    logsCheck.toContain('MCP catalogue unavailable');
    const logsCheckAgain = expect(logs);
    logsCheckAgain.not.toContain('PRIVATE-CANARY');
  } finally {
    database.query = query;
  }
}
it('hides missing and foreign ids equally and sanitises failed reads', refusedAndSafe);

/** Keep the first page bounded without reporting a guessed total. */
async function boundedGrants()
{
  for (let index = 0; index < 101; index++) {
    await append(subject, SharedEvent.GrantGiven, { resourceType: GrantResource.ToolServer,
      resourceId: IntegrationExample.Server,
      granteeKind: AccessRole.Member, granteeId: `old-${index}`, grantedBy: ActorId.Owner },
        IntegrationExample.Silo, false);
  }
  await project();
  const response = await facts();
  const allowedForCheck = expect(response.allowedFor);
  allowedForCheck.toMatchObject({ complete: false, grantTotal: null, iam: IntegrationExample.Applying });
  assert.equal(response.allowedFor.grants.length, 100);
}
it('keeps overflowing saved grants incomplete without a guessed total', boundedGrants, 120_000);

/** Check the read deadline and prevent network calls or saved changes. */
async function boundedReadWithoutEffects()
{
  const read = nats.store.readStream.bind(nats.store);
  const actualNow = performance.now.bind(performance);
  let offset = 0;
  let checks = 0;
  function now()
  {
    return actualNow() + offset;
  }
  function unexpected(): never
  {
    throw new Error('Unexpected effect');
  }
  async function* slow(stream: string, from?: number, deadline?: number)
  {
    assert.doesNotMatch(stream, /conversation|participation|\*/u);
    if (stream === IntegrationExample.OwnerStream) {
      checks++;
      assert.ok(offset > 2000);
    }
    yield* read(stream, from, deadline);
    if (stream === IntegrationExample.ServerStream) {
      offset = 2500;
    }
  }
  const clock = vi.spyOn(performance, 'now');
  clock.mockImplementation(now);
  const streams = vi.spyOn(nats.store, 'readStream');
  streams.mockImplementation(slow);
  const writes = vi.spyOn(nats.store, 'append');
  writes.mockImplementation(unexpected);
  const fetches = vi.spyOn(globalThis, 'fetch');
  fetches.mockImplementation(unexpected);
  const requests = vi.spyOn(https, 'request');
  requests.mockImplementation(unexpected);
  try {
    assert.equal((await get()).statusCode, 200);
    assert.equal(checks, 1);
    const writesCheck = expect(writes);
    writesCheck.not.toHaveBeenCalled();
    const fetchesCheck = expect(fetches);
    fetchesCheck.not.toHaveBeenCalled();
    const requestsCheck = expect(requests);
    requestsCheck.not.toHaveBeenCalled();
  } finally {
    clock.mockRestore();
    streams.mockRestore();
    writes.mockRestore();
    fetches.mockRestore();
    requests.mockRestore();
  }
}
it('loads history before one access check without writes or outside requests', boundedReadWithoutEffects);

/** Protect private account details when verification cannot finish. */
async function accountVerificationUnavailable(accountMode: typeof AssistantKind.Personal | typeof IntegrationExample.Company)
{
  const policy = await readToolPolicy(nats.store, IntegrationExample.Silo, IntegrationExample.Server);
  const snapshot = { ...policy.catalogue!, accountMode };
  await append(IntegrationExample.ServerStream, 'mcp.server_discovered', snapshot);
  const response = await facts();
  const connectedCheck = expect(response.connected);
  connectedCheck.toMatchObject({ status: IntegrationExample.NoVerification, accountMode });
  assert.equal(response.availability.status, IntegrationExample.Unavailable);
  const extra = { ...response, locator: 'PRIVATE-CANARY' };
  const parsed = integrationFactsSchema.safeParse(extra);
  assert.equal(parsed.success, false);
}
it.each([AssistantKind.Personal, IntegrationExample.Company] as const)('does not verify the %s account',
  accountVerificationUnavailable);

/** Reject a lookup that outlives its permitted read window. */
async function deadlineIsBounded()
{
  const query = database.query.bind(database);
  const held = Promise.withResolvers<void>();
  database.query = async function hold<Arguments extends Parameters<typeof query>>(
    ...parameters: Arguments
  )
  {
    await held.promise;
    return query(parameters[0], parameters[1]);
  };
  try {
    const response = await get();
    assert.equal(response.statusCode, 503);
    const jsonCheck = expect(readFailure(response));
    jsonCheck.toEqual({ status: IntegrationExample.Unavailable });
  } finally {
    database.query = query;
    held.resolve();
  }
}
it('ends a held content read at its own deadline', deadlineIsBounded, 20_000);
