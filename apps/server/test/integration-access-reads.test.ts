/** @file Check candidate lists and grant history before and after a permission change. */

import assert from 'node:assert/strict';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { setTimeout as delay } from 'node:timers/promises';

import { encodeSession } from '@opencrane/auth/session';
import { createStore } from '@opencrane/authz/client';
import { grantStream, memberAuthorisation } from '@opencrane/authz/members';
import { databases, openfga } from '@opencrane/authz/testing';
import { grantRevokedDataSchema } from '@opencrane/events-grants';
import type { EventEnvelope } from '@opencrane/events-envelope/types';
import { appendEvent, natsFixture } from '@opencrane/event-store/testing';
import { MemberAccessRefused, readActiveMember } from '@opencrane/people/member-authority';
import { createLogger } from '@opencrane/observability';
import { groups } from '@opencrane/projections/groups';
import { members } from '@opencrane/projections/members';
import { modelAccess } from '@opencrane/projections/model-access';
import { pgDb } from '@opencrane/projections/postgres';
import { ProjectionRunner } from '@opencrane/projections/runner';
import { rebuildModelAccessProjection } from '@opencrane/projections/model-access-rebuild';
import { rebuildMemberProjection } from '@opencrane/projections/rebuild';
import { testAuthConfig } from '@opencrane/auth/testing/fixtures';

import type { GrantReadFixtureEvent } from './tools/integrations/support/grants.types.ts';
import { buildServer } from '../src/server.ts';
import {
  AccessRole, ActorId, SharedEvent, GrantResource, AssistantKind, HttpMethod,
} from './conversations/examples.ts';
import { IntegrationExample } from './tools/integrations/support/examples.ts';
import {
  readAudience, readCandidates, readFailure,
} from './tools/integrations/support/access-replies.ts';

const config = testAuthConfig({ expectedOrgId: IntegrationExample.Organisation });
const path = '/api/org/integrations/fixture/access';
const subject = grantStream(GrantResource.ToolServer, IntegrationExample.Server);
const logger = createLogger('access-reads-test', { level: 'silent' });
let nats: Awaited<ReturnType<typeof natsFixture>>;
let fga: Awaited<ReturnType<typeof openfga>>;
let dbs: Awaited<ReturnType<typeof databases>>;
let app: ReturnType<typeof buildServer>;
let auth: ReturnType<typeof memberAuthorisation>;
let database: ReturnType<typeof pgDb>;
let runner: ProjectionRunner;
let counter = 0;

/** Record a fixture event and apply it to the local permissions when requested. */
async function appendAndAuthorise(
  { stream, type, data, silo = IntegrationExample.Silo, apply = true }: GrantReadFixtureEvent,
)
{
  const { event: record } = await appendEvent(nats.store, {
    id: `read-fixture-${++counter}`, subject: stream, type, silo, data,
  });
  if (apply && silo === IntegrationExample.Silo && auth.handler.eventTypes.includes(type)) {
    await auth.handler.handle(record, database);
  }
  return record;
}

/** Advance the local read models to the saved grant position. */
async function project()
{
  for (const projection of [members, groups, modelAccess]) await runner.run(projection);
}

/** Use the test session subject as the member identifier. */
function memberId(_silo: string, _issuer: string, sub: string)
{
  return Promise.resolve(sub);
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
  for (const projection of [members, groups, modelAccess]) await runner.initialise(projection);
  for (const [id, role] of [[ActorId.Owner, ActorId.Owner], [AccessRole.Admin, AccessRole.Admin],
    [ActorId.Bob, AccessRole.Member]]) {
    await appendAndAuthorise({
      stream: `member-${id}`, type: SharedEvent.MemberJoined,
      data: { memberId: id, role,
        email: `${id}@example.test`, displayName: id, invitationId: `invite-${id}` },
    });
  }
  await appendAndAuthorise({
    stream: 'team-sales', type: IntegrationExample.TeamCreated,
    data: {
      teamId: 'sales', name: 'Sales', createdBy: ActorId.Owner,
    },
  });
  await appendAndAuthorise({
    stream: 'team-sales', type: IntegrationExample.TeamMemberAdded,
    data: {
      teamId: 'sales', memberId: ActorId.Bob, addedBy: ActorId.Owner,
    },
  });
  await appendAndAuthorise({
    stream: IntegrationExample.AssistantStream, type: SharedEvent.AssistantCreated,
    data: {
      assistantId: 'helper', kind: AssistantKind.Personal, ownerId: ActorId.Bob,
    },
  });
  for (const silo of [IntegrationExample.Silo, IntegrationExample.Foreign]) {
    const serverId = silo === IntegrationExample.Silo ? IntegrationExample.Server : IntegrationExample.Foreign;
    await appendAndAuthorise({
      stream: `mcp-${serverId}`, type: IntegrationExample.Registered,
      data: { serverId, kind: IntegrationExample.Remote,
        locator: 'https://fixture.example.test/private-canary', registeredBy: ActorId.Owner },
      silo,
    });
  }
  await appendAndAuthorise({
    stream: 'member-stranger', type: SharedEvent.MemberJoined,
    data: { memberId: 'stranger', role: AccessRole.Member,
      email: 'stranger@example.test', displayName: 'Foreign canary',
        invitationId: IntegrationExample.Foreign },
    silo: IntegrationExample.Foreign,
  });
  for (const [granteeKind, granteeId] of [[AccessRole.Member, ActorId.Bob], [AssistantKind.Team, 'sales'],
    [IntegrationExample.Assistant, 'helper']]) {
    await appendAndAuthorise({
      stream: subject, type: SharedEvent.GrantGiven,
      data: { resourceType: GrantResource.ToolServer, resourceId: IntegrationExample.Server,
        granteeKind, granteeId, grantedBy: ActorId.Owner },
    });
  }
  await project();
  const options = { silo: IntegrationExample.Silo, store: nats.store, db: database, binding,
    feed: { memberId } };
  app = buildServer(config, { modelAccess: options });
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
function get(url = path, actor: string = ActorId.Owner)
{
  const session = { sub: actor, orgId: IntegrationExample.Organisation, roles: [],
    authTime: 1790856000, exp: 2000000000 };
  const headers = { cookie: `${config.cookieName}=${encodeSession(config, session)}` };
  const request = { method: HttpMethod.Read, url, headers };
  return app.inject(request);
}

/** Expose only the eligible recipients and their current grant state. */
async function readsSourcesAndCandidates()
{
  const position = await nats.store.head();
  const read = nats.store.readStream.bind(nats.store);
  nats.store.readStream = async function* bounded(stream, from, deadline)
  {
    assert.doesNotMatch(stream, /\*|conversation|participation/u);
    yield* read(stream, from, deadline);
  };
  try {
    const response = await get();
    assert.equal(response.statusCode, 200, response.body);
    assert.equal(response.headers['cache-control'], 'no-store');
    const jsonCheck = expect(readAudience(response));
    jsonCheck.toMatchObject({ serverId: IntegrationExample.Server, complete: true, grantTotal: 3,
      expectedSequence: await nats.store.head(subject), projection: { content: 'current', iam: 'current' },
      grants: [
        { source: IntegrationExample.Assistant, displayName: 'bob personal assistant',
          state: IntegrationExample.Granted },
        { source: 'direct', displayName: ActorId.Bob, state: IntegrationExample.Granted },
        { source: 'group', displayName: 'Sales', state: IntegrationExample.Granted },
      ] });
    assert.doesNotMatch(response.body, /private-canary|Foreign canary|availability/u);
    const membersPage = await get(`${path}/candidates?kind=member&limit=1`, AccessRole.Admin);
    const jsonCheckAgain = expect(readCandidates(membersPage));
    jsonCheckAgain.toMatchObject({ rows: [{ id: AccessRole.Admin }], next: AccessRole.Admin });
    const nextPage = await get(`${path}/candidates?kind=member&limit=100&after=admin`);
    const nextPageReply = expect(readCandidates(nextPage));
    nextPageReply.toMatchObject({ rows: [{ id: ActorId.Bob }, { id: ActorId.Owner }], next: null });
    const teams = await get(`${path}/candidates?kind=team`);
    const teamsReply = expect(readCandidates(teams));
    teamsReply.toMatchObject({ rows: [{ id: 'sales', memberCount: 1 }], next: null });
    const assistants = await get(`${path}/candidates?kind=assistant`);
    const assistantsReply = expect(readCandidates(assistants));
    assistantsReply.toMatchObject({ rows: [{ id: 'helper', displayName: 'bob personal assistant' }] });
    assert.equal(await nats.store.head(), position);
  } finally {
    nats.store.readStream = read;
  }
}
it('reads named sources and bounded choices without wildcard history or writes', readsSourcesAndCandidates);

/** Reject access to another silo and invalid page requests. */
async function refusesInvalidReads()
{
  for (const suffix of ['', '/candidates?kind=member']) {
    for (const actor of [ActorId.Bob, 'stranger', 'missing']) {
      const response = await get(`${path}${suffix}`, actor);
      assert.equal(response.statusCode, 403);
      assert.equal(response.headers['cache-control'], 'no-store');
    }
    for (const id of [IntegrationExample.Foreign, 'missing']) {
      assert.equal((await get(`${path.replace(IntegrationExample.Server, id)}${suffix}`)).statusCode, 404);
    }
  }
  for (const query of ['kind=member&limit=0', 'kind=member&limit=101', 'kind=member&limit=1.5',
    'kind=member&limit=9007199254740992', 'kind=member&after=bad!', 'kind=unknown',
    'kind=member&unexpected=value']) {
    assert.equal((await get(`${path}/candidates?${query}`)).statusCode, 400);
  }
  assert.equal((await get(`${path}?unexpected=value`)).statusCode, 400);
}
it('refuses outsiders, foreign and unknown servers and invalid page inputs', refusesInvalidReads);

/** Keep former recipients visible in historic grants after a rebuild. */
async function labelsDepartedGrantHolderAfterReplay()
{
  const grant = await appendAndAuthorise({
    stream: subject, type: SharedEvent.GrantGiven,
    data: { resourceType: GrantResource.ToolServer,
      resourceId: IntegrationExample.Server, granteeId: ActorId.Bob, granteeKind: AccessRole.Member,
        grantedBy: ActorId.Owner },
  });
  await appendAndAuthorise({
    stream: IntegrationExample.MemberStream, type: IntegrationExample.MemberRemoved,
      data: { memberId: ActorId.Bob, removedBy: ActorId.Owner },
  });
  await project();
  try {
    const before = await get();
    assert.equal(before.statusCode, 200, before.body);
    const expected = { complete: true, grantTotal: 3, grants: [
      { granteeKind: IntegrationExample.Assistant, granteeId: 'helper' },
      { granteeKind: AccessRole.Member, granteeId: ActorId.Bob, displayName: ActorId.Bob,
        state: IntegrationExample.Granted, membershipStatus: IntegrationExample.Departed,
          eventId: grant.id },
      { granteeKind: AssistantKind.Team, granteeId: 'sales' },
    ] };
    const jsonCheck = expect(readAudience(before));
    jsonCheck.toMatchObject(expected);
    const choices = await get(`${path}/candidates?kind=member`);
    const jsonCheckAgain = expect(readCandidates(choices));
    jsonCheckAgain.toMatchObject({ rows: [{ id: AccessRole.Admin }, { id: ActorId.Owner }] });
    const teams = await get(`${path}/candidates?kind=team`);
    const teamsReply = expect(readCandidates(teams));
    teamsReply.toMatchObject({ rows: [{ id: 'sales', memberCount: 0 }] });
    assert.equal((await auth.check(ActorId.Bob, AccessRole.Member)).allowed, false);
    await assert.rejects(readActiveMember(nats.store, auth.binding, ActorId.Bob), MemberAccessRefused);
    const position = await nats.store.head();
    await rebuildModelAccessProjection(database, nats.reader, logger, { verify: true });
    await rebuildMemberProjection(database, nats.reader, logger, { verify: true });
    const after = await get();
    assert.equal(after.statusCode, 200, after.body);
    const afterReply = expect(readAudience(after));
    afterReply.toMatchObject(expected);
    const original = readAudience(before);
    const replayed = readAudience(after);
    const replayComparison = { ...replayed, loadedAt: original.loadedAt };
    const replayComparisonCheck = expect(replayComparison);
    replayComparisonCheck.toEqual(original);
    assert.equal((await auth.check(ActorId.Bob, AccessRole.Member)).allowed, false);
    await assert.rejects(readActiveMember(nats.store, auth.binding, ActorId.Bob), MemberAccessRefused);
    assert.equal(await nats.store.head(), position);
  } finally {
    await appendAndAuthorise({
      stream: IntegrationExample.MemberStream, type: SharedEvent.MemberJoined,
      data: { memberId: ActorId.Bob, role: AccessRole.Member,
        email: 'bob@example.test', displayName: ActorId.Bob, invitationId: 'invite-bob' },
    });
    await project();
  }
}
it('labels Bob departed while keeping his saved grant before and after replay',
  labelsDepartedGrantHolderAfterReplay, 120_000);

/** Expose projection progress before and after a permission change is applied. */
async function reportsLagAndReplays()
{
  const revoke = await appendAndAuthorise({
    stream: subject, type: IntegrationExample.GrantRevoked,
    data: { resourceType: GrantResource.ToolServer,
      resourceId: IntegrationExample.Server, granteeId: ActorId.Bob, granteeKind: AccessRole.Member,
        revokedBy: ActorId.Owner },
    silo: IntegrationExample.Silo, apply: false,
  });
  const lagging = await get();
  const jsonCheck = expect(readAudience(lagging));
  jsonCheck.toMatchObject({ complete: false, grantTotal: null,
    projection: { content: IntegrationExample.Applying, iam: IntegrationExample.Applying } });
  await project();
  const pending = await get();
  const jsonCheckAgain = expect(readAudience(pending));
  jsonCheckAgain.toMatchObject({ projection: { content: 'current', iam: IntegrationExample.Applying },
  });
  const pendingGrants = readAudience(pending).grants;
  const responseCheck = expect(pendingGrants[1]);
  responseCheck.toMatchObject({ state: IntegrationExample.Revoked, eventId: revoke.id });
  await auth.handler.handle(revoke, database);
  await appendAndAuthorise({
    stream: IntegrationExample.MemberStream, type: IntegrationExample.MemberRemoved,
      data: { memberId: ActorId.Bob, removedBy: ActorId.Owner },
  });
  await project();
  const before = await get();
  const page = await get(`${path}/candidates?kind=member`);
  const pageReply = expect(readCandidates(page));
  pageReply.toMatchObject({ rows: [{ id: AccessRole.Admin }, { id: ActorId.Owner }] });
  const position = await nats.store.head();
  await rebuildModelAccessProjection(database, nats.reader, logger, { verify: true });
  await rebuildMemberProjection(database, nats.reader, logger, { verify: true });
  const after = await get();
  const original = readAudience(before);
  const replayed = readAudience(after);
  const responseCheckAgain = expect({ ...replayed, loadedAt: original.loadedAt });
  responseCheckAgain.toEqual(original);
  assert.equal(await nats.store.head(), position);
}
it('keeps pending revokes visible, omits departed choices and restores equal reads by replay',
  reportsLagAndReplays);

/** Simulate a grant stored under a different installation. */
function foreignGrantEvent(record: EventEnvelope): EventEnvelope
{
  return { ...record, silo: IntegrationExample.Foreign };
}

function wrongGrantEventType(record: EventEnvelope): EventEnvelope
{
  return { ...record, type: IntegrationExample.MemberRemoved };
}

function differentGrantHolder(record: EventEnvelope): EventEnvelope
{
  const fields = grantRevokedDataSchema.parse(record.data);
  return { ...record, data: { ...fields, granteeId: 'another-person' } };
}

async function refusesMismatchedGrantEvent(change: (record: EventEnvelope) => EventEnvelope)
{
  const revoke = await appendAndAuthorise({
    stream: subject, type: IntegrationExample.GrantRevoked,
    data: { resourceType: GrantResource.ToolServer,
      resourceId: IntegrationExample.Server, granteeId: ActorId.Bob, granteeKind: AccessRole.Member,
        revokedBy: ActorId.Owner },
  });
  await project();
  assert.equal((await get()).statusCode, 200);
  const read = nats.store.readStream.bind(nats.store);
  let replacements = 0;
  // Simulate a damaged referenced event while keeping its id and position unchanged.
  nats.store.readStream = async function* mismatched(stream, from, deadline)
  {
    for await (const row of read(stream, from, deadline)) {
      if (stream === subject && row.event.id === revoke.id) {
        replacements += 1;
        yield { ...row, event: change(row.event) };
      } else {
        yield row;
      }
    }
  };
  try {
    const response = await get();
    assert.equal(replacements, 1);
    assert.equal(response.statusCode, 503, response.body);
    const jsonCheck = expect(readFailure(response));
    jsonCheck.toEqual({ status: IntegrationExample.Unavailable });
    assert.equal(response.headers['cache-control'], 'no-store');
  } finally {
    nats.store.readStream = read;
  }
}

async function refusesForeignGrantEvent()
{
  await refusesMismatchedGrantEvent(foreignGrantEvent);
}
it('refuses a referenced grant event from another silo', refusesForeignGrantEvent);

async function refusesWrongGrantEventType()
{
  await refusesMismatchedGrantEvent(wrongGrantEventType);
}
it('refuses a referenced event with a non-grant event type', refusesWrongGrantEventType);

async function refusesDifferentGrantHolder()
{
  await refusesMismatchedGrantEvent(differentGrantHolder);
}
it('refuses a referenced grant event for a different grantee', refusesDifferentGrantHolder);

async function slowReadSurvivesChatActivity()
{
  const query = database.query.bind(database);
  let waited = false;
  database.query = async function slow<Arguments extends Parameters<typeof query>>(
    ...parameters: Arguments
  )
  {
    if (!waited && parameters[0].includes('projection_checkpoints')) {
      waited = true;
      await appendAndAuthorise({
        stream: 'conversation-unrelated', type: SharedEvent.TurnStarted,
        data: { conversationId: 'unrelated', turnId: 'unrelated-turn', assistantId: 'helper' },
      });
      await delay(2100);
    }
    return query(parameters[0], parameters[1]);
  };
  try {
    assert.equal((await get()).statusCode, 200);
    assert.equal(waited, true);
  } finally {
    database.query = query;
  }
}
it('allows authorised reads over two seconds despite unrelated chat activity', slowReadSurvivesChatActivity);

/** Keep internal access failures out of the API response. */
async function unavailableReadIsSanitised()
{
  const query = database.query.bind(database);
  database.query = function unavailable()
  {
    return Promise.reject(new Error('private-error-canary'));
  };
  try {
    for (const url of [path, `${path}/candidates?kind=member`]) {
      const response = await get(url);
      assert.equal(response.statusCode, 503);
      const jsonCheck = expect(readFailure(response));
      jsonCheck.toEqual({ status: IntegrationExample.Unavailable });
      assert.equal(response.headers['cache-control'], 'no-store');
      const bodyCheck = expect(response.body);
      bodyCheck.not.toContain('private-error-canary');
    }
  } finally {
    database.query = query;
  }
}
it('returns an unknown read outcome without exposing private error details', unavailableReadIsSanitised);

async function overflowIsIncomplete()
{
  assert.equal((await get()).statusCode, 200);
  for (let index = 0; index < 101; index++) {
    await appendAndAuthorise({
      stream: subject, type: SharedEvent.GrantGiven,
      data: { resourceType: GrantResource.ToolServer, resourceId: IntegrationExample.Server,
        granteeKind: AccessRole.Member, granteeId: `historical-${index}`, grantedBy: ActorId.Owner },
      silo: IntegrationExample.Silo, apply: false,
    });
  }
  await project();
  const response = await get();
  const jsonCheck = expect(readAudience(response));
  jsonCheck.toMatchObject({ complete: false, grantTotal: null });
  const received = readAudience(response);
  assert.equal(received.grants.length, 100);
}
it('marks overflowing grants incomplete without inventing an exact audience count',
  overflowIsIncomplete, 120_000);
