/** @file Check who can save and recover an integration grant as membership changes. */

import assert from 'node:assert/strict';
import { afterAll, beforeAll, expect, it } from 'vitest';
import type { LightMyRequestResponse } from 'fastify';

import type { EventEnvelope } from '@opencrane/events-envelope/types';
import { encodeSession } from '@opencrane/auth/session';
import { createStore } from '@opencrane/authz/client';
import { grantStream, memberAuthorisation } from '@opencrane/authz/members';
import { databases, openfga } from '@opencrane/authz/testing';
import { appendEvent, event, natsFixture } from '@opencrane/event-store/testing';
import { createLogger } from '@opencrane/observability';
import { history } from '@opencrane/event-store/event-history';
import { members } from '@opencrane/projections/members';
import { pgDb } from '@opencrane/projections/postgres';
import { ProjectionRunner } from '@opencrane/projections/runner';
import { rebuildMemberProjection } from '@opencrane/projections/rebuild';
import { testAuthConfig } from '@opencrane/auth/testing/fixtures';

import type { GrantFixtureEvent } from './tools/integrations/support/grants.types.ts';
import { buildServer } from '../src/server.ts';
import {
  AccessRole, ActorId, SharedEvent, WorkStatus, MessageField, GrantResource,
  AssistantKind, SessionFrame, HttpMethod,
} from './conversations/examples.ts';
import { IntegrationExample } from './tools/integrations/support/examples.ts';
import {
  readReceipt, readChange, readMissing, readFailure,
} from './tools/integrations/support/access-replies.ts';

const config = testAuthConfig({ expectedOrgId: IntegrationExample.Organisation });
const subject = grantStream(GrantResource.ToolServer, IntegrationExample.Server);
const path = '/api/org/integrations/fixture/access/changes';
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
  { stream, type, data, silo = IntegrationExample.Silo }: GrantFixtureEvent,
)
{
  const { event: record } = await appendEvent(nats.store, {
    id: `access-fixture-${++counter}`, subject: stream, type, silo, data,
  });
  if (silo === IntegrationExample.Silo && auth.handler.eventTypes.includes(type)) {
    await auth.handler.handle(record, database);
  }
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
  runner = new ProjectionRunner(database, nats.reader,
    createLogger('integration-access-test', { level: 'silent' }));
  await runner.initialise(members);
  for (const [id, role] of [[ActorId.Owner, ActorId.Owner], [ActorId.Bob, AccessRole.Member],
    [AccessRole.Admin, AccessRole.Admin]]) {
    await appendAndAuthorise({
      stream: `member-${id}`, type: SharedEvent.MemberJoined,
      data: {
        memberId: id, role, email: `${id}@example.test`,
        displayName: id, invitationId: `invite-${id}`,
      },
    });
  }
  await appendAndAuthorise({
    stream: 'team-sales', type: IntegrationExample.TeamCreated,
    data: {
      teamId: 'sales', name: 'Sales', createdBy: ActorId.Owner,
    },
  });
  await appendAndAuthorise({
    stream: IntegrationExample.AssistantStream, type: SharedEvent.AssistantCreated,
    data: {
      assistantId: 'helper', kind: AssistantKind.Personal, ownerId: ActorId.Bob,
    },
  });
  await appendAndAuthorise({
    stream: IntegrationExample.ServerStream, type: IntegrationExample.Registered,
    data: {
      serverId: IntegrationExample.Server, kind: IntegrationExample.Remote,
        locator: 'https://fixture.example.test/mcp',
      registeredBy: ActorId.Owner,
    },
  });
  const modelAccess = { silo: IntegrationExample.Silo, store: nats.store, db: database, binding,
    feed: { memberId } };
  app = buildServer(config, { modelAccess });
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

/** Sign a fresh session for the chosen acting member and browser origin. */
function headers(actor: string = ActorId.Owner, origin: string = IntegrationExample.Origin)
{
  const session = { sub: actor, orgId: IntegrationExample.Organisation, roles: [],
    authTime: 1790856000, exp: 2000000000 };
  return { origin, cookie: `${config.cookieName}=${encodeSession(config, session)}` };
}

/** Build a grant request using the current position of the tool server’s grant stream. */
async function command(granteeKind: string = AccessRole.Member, granteeId: string = ActorId.Bob,
  action: string = IntegrationExample.Grant)
{
  return { commandId: `change-${++counter}`, expectedSequence: await nats.store.head(subject),
    granteeKind, granteeId, action };
}

/** Send a signed command through the same route as the access editor. */
function post(payload: Awaited<ReturnType<typeof command>>, actor: string = ActorId.Owner,
  origin: string = IntegrationExample.Origin,
  url = path)
{
  const requestHeaders = headers(actor, origin);
  const request = { method: HttpMethod.Write, url, headers: requestHeaders, payload };
  return app.inject(request);
}

/** Read the selected integration as the signed-in member. */
function get(commandId: string, actor: string = ActorId.Owner)
{
  const requestHeaders = headers(actor);
  const request = { method: HttpMethod.Read, url: `${path}/${commandId}`, headers: requestHeaders };
  return app.inject(request);
}

/** Bind each successful write to its first receipt through retries and replay. */
async function savesOneGrantAndOriginalReceipt()
{
  for (const [kind, id] of [[AccessRole.Member, ActorId.Bob], [AssistantKind.Team, 'sales'],
    [IntegrationExample.Assistant, 'helper']]) {
    const input = await command(kind, id);
    const saved = await post(input);
    assert.equal(saved.statusCode, 200, saved.body);
    const rows = await history(nats.store, subject, IntegrationExample.Silo);
    const original = rows.at(-1)!;
    const receipt = { status: WorkStatus.Appended, serverId: IntegrationExample.Server,
      commandId: input.commandId,
      operation: SharedEvent.GrantGiven, sequence: original.sequence, changeId: original.event.id };
    const jsonCheck = expect(readReceipt(saved));
    jsonCheck.toEqual(receipt);
    const dataCheck = expect(original.event.data);
    dataCheck.toEqual({ resourceType: GrantResource.ToolServer, resourceId: IntegrationExample.Server,
      granteeKind: kind, granteeId: id, grantedBy: ActorId.Owner });
    const repeated = await post(input);
    const repeatedReceipt = readReceipt(repeated);
    const repeatedReceiptCheck = expect(repeatedReceipt);
    repeatedReceiptCheck.toEqual(receipt);
    const pending = await get(input.commandId);
    const pendingChange = readChange(pending);
    const expectedPendingChange = {
      ...receipt, projection: { content: IntegrationExample.Applying, iam: IntegrationExample.Applying },
    };
    const pendingChangeCheck = expect(pendingChange);
    pendingChangeCheck.toMatchObject(expectedPendingChange);
    await runner.run(members);
    await auth.handler.handle(original.event, database);
    const current = await get(input.commandId);
    const currentChange = readChange(current);
    const expectedCurrentChange = {
      ...receipt, currentSequence: original.sequence,
      projection: { content: 'current', iam: 'current' },
    };
    const currentChangeCheck = expect(currentChange);
    currentChangeCheck.toEqual(expectedCurrentChange);
    assert.equal(await nats.store.head(subject), original.sequence);
  }
}
it('saves one typed grant and returns its original receipt and separate progress',
  savesOneGrantAndOriginalReceipt);

/** Reject invalid origin, target, role or request shape without recording a grant. */
async function refusesUntrustedChanges()
{
  const input = await command();
  const staleInput = { ...input, expectedSequence: 0 };
  const extraFieldInput = { ...input, secret: 'synthetic-canary' };
  const wrongKindInput = { ...input, granteeKind: AssistantKind.Team, granteeId: ActorId.Bob };
  const missingAssistantInput = { ...input, granteeKind: IntegrationExample.Assistant,
    granteeId: 'missing' };
  const missingServerPath = path.replace(IntegrationExample.Server, 'missing');
  const attempts = [
    post(input, ActorId.Bob), post(input, ActorId.Owner, 'https://other.example.test'),
    post(staleInput), post(extraFieldInput), post(wrongKindInput), post(missingAssistantInput),
    post(input, ActorId.Owner, IntegrationExample.Origin, missingServerPath),
  ];
  const responses = await Promise.all(attempts);
  const statusCodes = responses.map(statusCode);
  const statusCodesCheck = expect(statusCodes);
  statusCodesCheck.toEqual([403, 403, 409, 400, 409, 409, 409]);
  const refused = await get(input.commandId, ActorId.Bob);
  assert.equal(refused.statusCode, 403);
  const missing = await get(input.commandId);
  const missingChange = readMissing(missing);
  const expectedMissingChange = { status: IntegrationExample.Unconfirmed };
  const missingChangeCheck = expect(missingChange);
  missingChangeCheck.toEqual(expectedMissingChange);
  assert.equal(await nats.store.head(subject), input.expectedSequence);
}

/** Compare the HTTP outcomes in the same order as the attempted commands. */
function statusCode(response: LightMyRequestResponse)
{
  return response.statusCode;
}
it('refuses non-admin, wrong Origin, stale, unknown targets and extra fields without a grant',
  refusesUntrustedChanges);

/** Refuse a deleted or foreign recipient before changing any grant. */
async function refusesInactiveAndForeignTargets()
{
  await appendAndAuthorise({
    stream: 'member-left', type: SharedEvent.MemberJoined,
    data: { memberId: 'left', role: AccessRole.Member,
      email: 'left@example.test', displayName: 'Left', invitationId: 'invite-left' },
  });
  await appendAndAuthorise({
    stream: 'member-left', type: IntegrationExample.MemberRemoved, data: { memberId: 'left',
      removedBy: ActorId.Owner },
  });
  await appendAndAuthorise({
    stream: 'assistant-inactive', type: SharedEvent.AssistantCreated,
    data: {
      assistantId: IntegrationExample.Inactive, kind: AssistantKind.Personal, ownerId: ActorId.Bob,
    },
  });
  await appendAndAuthorise({
    stream: 'assistant-inactive', type: IntegrationExample.AssistantChanged,
    data: {
      assistantId: IntegrationExample.Inactive, active: false, changedFields: ['active'],
        changedBy: ActorId.Owner,
    },
  });
  for (const [kind, id] of [[AccessRole.Member, 'left'], [IntegrationExample.Assistant,
    IntegrationExample.Inactive]]) {
    const input = await command(kind, id);
    const response = await post(input);
    assert.equal(response.statusCode, 409);
  }
  for (const [kind, data] of [
    [AccessRole.Member, { memberId: IntegrationExample.Foreign, role: AccessRole.Member,
      email: 'foreign@example.test',
      displayName: 'Foreign', invitationId: 'invite-foreign' }],
    [IntegrationExample.Assistant, { assistantId: IntegrationExample.Foreign,
      ownerId: IntegrationExample.Foreign, kind: AssistantKind.Personal }],
    [AssistantKind.Team, { teamId: IntegrationExample.Foreign, name: 'Foreign',
      createdBy: IntegrationExample.Foreign }],
  ] as const) {
    const type = kind === AccessRole.Member ? SharedEvent.MemberJoined : `${kind}.created`;
    await appendAndAuthorise({
      stream: `${kind}-foreign`, type, data, silo: IntegrationExample.Other,
    });
    const input = await command(kind, IntegrationExample.Foreign);
    const response = await post(input);
    assert.equal(response.statusCode, 409);
  }
  for (const serverId of [IntegrationExample.Foreign, IntegrationExample.Inactive]) {
    const silo = serverId === IntegrationExample.Foreign ? IntegrationExample.Other : IntegrationExample.Silo;
    await appendAndAuthorise({
      stream: `mcp-${serverId}`, type: IntegrationExample.Registered,
      data: {
        serverId, kind: IntegrationExample.Remote, locator: 'https://fixture.example.test/mcp',
          registeredBy: ActorId.Owner,
      },
      silo,
    });
    if (serverId === IntegrationExample.Inactive) {
      await appendAndAuthorise({
        stream: `mcp-${serverId}`, type: IntegrationExample.Unpublished,
        data: { serverId, unpublishedBy: ActorId.Owner },
      });
    }
    const prepared = await command();
    const input = { ...prepared, expectedSequence: 0 };
    const serverPath = path.replace(IntegrationExample.Server, serverId);
    const response = await post(input, ActorId.Owner, IntegrationExample.Origin, serverPath);
    const responseCheck = expect([403, 409]);
    responseCheck.toContain(response.statusCode);
    assert.equal(await nats.store.head(grantStream(GrantResource.ToolServer, serverId)), 0);
  }
}
it('refuses inactive people and assistants, foreign targets and unavailable servers',
  refusesInactiveAndForeignTargets);

/** Prevent a replay from changing the recorded actor or command. */
async function originalCannotBeChanged()
{
  const input = await command();
  const saved = await post(input);
  assert.equal(saved.statusCode, 200);
  const before = await nats.store.head(subject);
  const changes = [{ ...input, action: IntegrationExample.Revoke }, { ...input, granteeId: ActorId.Owner },
    { ...input, granteeKind: AssistantKind.Team }, { ...input, expectedSequence: before }];
  for (const changed of changes) {
    const response = await post(changed);
    assert.equal(response.statusCode, 409);
  }
  const changedActor = await post(input, AccessRole.Admin);
  assert.equal(changedActor.statusCode, 409);
  const repeated = await post(input);
  const repeatedReceipt = readReceipt(repeated);
  const originalReceipt = readReceipt(saved);
  const repeatedReceiptCheck = expect(repeatedReceipt);
  repeatedReceiptCheck.toEqual(originalReceipt);
  assert.equal(await nats.store.head(subject), before);
}
it('binds the original receipt to its actor, payload and expected position', originalCannotBeChanged);

/** Distinguish a lost acknowledgement from a conflicting write. */
async function recoverLostReplyAndConflict()
{
  const appendCommand = nats.store.append.bind(nats.store);
  for (const outcome of [IntegrationExample.Lost, IntegrationExample.Conflict] as const) {
    const input = await command();
    nats.store.append = async function uncertainAppend(command)
    {
      const record = { ...event(`interleaved-${outcome}`, 'team-sales', IntegrationExample.TeamMemberAdded),
        silo: IntegrationExample.Silo, data: { teamId: 'sales', memberId: ActorId.Bob,
          addedBy: ActorId.Owner } };
      const teamPosition = await nats.store.head('team-sales');
      const teamChange = { event: record, expectedSequence: teamPosition };
      await appendCommand(teamChange);
      await appendCommand(command);
      if (outcome === IntegrationExample.Lost)
        throw new Error('synthetic-canary');
      return { status: IntegrationExample.Conflict };
    };
    const saved = await post(input);
    nats.store.append = appendCommand;
    assert.equal(saved.statusCode, outcome === IntegrationExample.Lost ? 503 : 200);
    const bodyCheck = expect(saved.body);
    bodyCheck.not.toContain('synthetic-canary');
    const before = await nats.store.head(subject);
    const recovered = await get(input.commandId);
    const repeated = await post(input);
    const jsonCheck = expect(readReceipt(repeated));
    jsonCheck.toMatchObject({ commandId: input.commandId, sequence: before });
    const jsonCheckAgain = expect(readChange(recovered));
    jsonCheckAgain.toMatchObject(readReceipt(repeated));
    assert.equal(await nats.store.head(subject), before);
  }
  const input = await command();
  nats.store.append = async function competingAppend(command)
  {
    const record = { ...event('competing-grant', subject, SharedEvent.GrantGiven),
      silo: IntegrationExample.Silo,
      data: { resourceType: GrantResource.ToolServer, resourceId: IntegrationExample.Server,
        granteeId: 'sales',
        granteeKind: AssistantKind.Team, grantedBy: ActorId.Owner } };
    const competingCommand = { event: record, expectedSequence: input.expectedSequence };
    await appendCommand(competingCommand);
    return appendCommand(command);
  };
  try {
    const response = await post(input);
    assert.equal(response.statusCode, 409);
  } finally {
    nats.store.append = appendCommand;
  }
  const missing = await get(input.commandId);
  const missingChange = readMissing(missing);
  const expectedMissingChange = { status: IntegrationExample.Unconfirmed };
  const missingChangeCheck = expect(missingChange);
  missingChangeCheck.toEqual(expectedMissingChange);
  const rows = await history(nats.store, subject, IntegrationExample.Silo);
  assert.equal(rows.at(-1)!.event.id, 'competing-grant');
}
it('recovers the original after a lost append reply or identical append conflict',
  recoverLostReplyAndConflict);

/** Show incomplete grant evidence honestly while rebuilding projections. */
async function missingEvidenceStaysUnknownOrApplying()
{
  const input = await command();
  const read = nats.store.readStream.bind(nats.store);
  nats.store.readStream = async function* missingReceipt(stream, from, deadline)
  {
    if (stream === subject && from !== 1)
      return;
    yield* read(stream, from, deadline);
  };
  try {
    const response = await post(input);
    const change = readMissing(response);
    const expectedChange = { status: IntegrationExample.Unconfirmed };
    const changeCheck = expect(change);
    changeCheck.toEqual(expectedChange);
  } finally {
    nats.store.readStream = read;
  }
  const before = await nats.store.head(subject);
  await runner.run(members);
  const response = await get(input.commandId);
  const jsonCheck = expect(readChange(response));
  jsonCheck.toMatchObject({ projection: { content: 'current', iam: IntegrationExample.Applying } });
  await database.query('DELETE FROM projection_events WHERE projection = $1', ['members']);
  await database.query(`INSERT INTO projection_checkpoints VALUES ('model-access', $1)
    ON CONFLICT (name) DO UPDATE SET sequence = $1`, [before]);
  const pending = await get(input.commandId);
  const pendingChange = readChange(pending);
  const expectedPendingChange = { projection: { content: IntegrationExample.Applying,
    iam: IntegrationExample.Applying } };
  const pendingChangeCheck = expect(pendingChange);
  pendingChangeCheck.toMatchObject(expectedPendingChange);
  const logger = createLogger('access-replay-test', { level: 'silent' });
  await rebuildMemberProjection(database, nats.reader, logger);
  const rebuilt = await get(input.commandId);
  const rebuiltChange = readChange(rebuilt);
  const expectedRebuiltChange = { projection: { content: 'current', iam: IntegrationExample.Applying } };
  const rebuiltChangeCheck = expect(rebuiltChange);
  rebuiltChangeCheck.toMatchObject(expectedRebuiltChange);
  assert.equal(await nats.store.head(subject), before);
  const missing = await get('never-saved');
  const missingChange = readMissing(missing);
  const expectedMissingChange = { status: IntegrationExample.Unconfirmed };
  const missingChangeCheck = expect(missingChange);
  missingChangeCheck.toEqual(expectedMissingChange);
}
it('keeps missing evidence unknown or applying and rebuilds inventory without new events',
  missingEvidenceStaysUnknownOrApplying);

/** Allow a stale grant to be removed even after its recipient leaves. */
async function revokeDepartedTargetsAndLegacyGrant()
{
  for (const [kind, id] of [[AccessRole.Member, 'left'], [IntegrationExample.Assistant,
    IntegrationExample.Inactive], [AssistantKind.Team, 'sales']]) {
    const input = await command(kind, id, IntegrationExample.Revoke);
    const saved = await post(input);
    assert.equal(saved.statusCode, 200);
    const jsonCheck = expect(readReceipt(saved));
    jsonCheck.toMatchObject({ operation: IntegrationExample.GrantRevoked });
  }
  await appendAndAuthorise({
    stream: subject, type: IntegrationExample.GrantRevoked,
    data: {
      resourceType: GrantResource.ToolServer, resourceId: IntegrationExample.Server,
        granteeId: ActorId.Bob, revokedBy: ActorId.Owner,
    },
  });
  const input = await command();
  const saved = await post(input);
  assert.equal(saved.statusCode, 200);
}
it('allows departed targets to be revoked and reads kindless historical revokes',
  revokeDepartedTargetsAndLegacyGrant);

/** Keep a rejected request body out of responses and logs. */
async function refusesMalformedJsonWithoutEcho()
{
  const requestHeaders = { ...headers(), 'content-type': 'application/json' };
  const request = { method: HttpMethod.Write, url: path, headers: requestHeaders,
    payload: '{"synthetic-canary":invalid}' };
  const response = await app.inject(request);
  assert.equal(response.statusCode, 400);
  const bodyCheck = expect(response.body);
  bodyCheck.not.toContain('synthetic-canary');
}
it('does not echo malformed input in errors', refusesMalformedJsonWithoutEcho);

/** Check permission before reading privileged grant history. */
async function refusesNonAdminBeforeGrantHistory()
{
  const input = await command(AssistantKind.Team, 'sales');
  const read = nats.store.readStream.bind(nats.store);
  const grantReads: string[] = [];
  nats.store.readStream = async function* observeGrantHistory(stream, from, deadline)
  {
    if (stream === subject) {
      grantReads.push(stream);
    }
    yield* read(stream, from, deadline);
  };
  try {
    const response = await post(input, ActorId.Bob);
    assert.equal(response.statusCode, 403);
    const grantReadsCheck = expect(grantReads);
    grantReadsCheck.toEqual([]);
    const position = await nats.store.head(subject);
    assert.equal(position, input.expectedSequence);
  } finally {
    nats.store.readStream = read;
  }
}
it('refuses a non-admin before reading grant history', refusesNonAdminBeforeGrantHistory);

/** Give the selected member permission to manage tool grants. */
async function createAdmin(actor: string)
{
  const data = { memberId: actor, role: AccessRole.Admin, email: `${actor}@example.test`,
    displayName: actor, invitationId: `invite-${actor}` };
  await appendAndAuthorise({
    stream: `member-${actor}`, type: SharedEvent.MemberJoined, data,
  });
}

/** Withdraw administrator access before completing the request. */
async function demoteAdmin(actor: string)
{
  const data = { memberId: actor, previousRole: AccessRole.Admin, newRole: AccessRole.Member,
    changedBy: ActorId.Owner };
  await appendAndAuthorise({
    stream: `member-${actor}`, type: SharedEvent.MemberRoleChanged, data,
  });
}

/** Check authority again if the administrator loses their role during preparation. */
async function refusesDemotionAfterPreparation()
{
  const actor = 'preparation-admin';
  await createAdmin(actor);
  const input = await command(IntegrationExample.Assistant, 'helper');
  const read = nats.store.readStream.bind(nats.store);
  let demoted = false;
  nats.store.readStream = async function* demoteAfterTargetHistory(stream, from, deadline)
  {
    yield* read(stream, from, deadline);
    if (stream === IntegrationExample.AssistantStream && !demoted) {
      demoted = true;
      await demoteAdmin(actor);
    }
  };
  try {
    const response = await post(input, actor);
    assert.equal(demoted, true);
    assert.equal(response.statusCode, 403);
    const position = await nats.store.head(subject);
    assert.equal(position, input.expectedSequence);
  } finally {
    nats.store.readStream = read;
  }
}
it('renews admin authority after target preparation', refusesDemotionAfterPreparation);

/** Protect an earlier receipt if authority changes while replaying it. */
async function refusesDemotionDuringRepeatHistory()
{
  const actor = 'repeat-admin';
  await createAdmin(actor);
  const input = await command(AssistantKind.Team, 'sales');
  const saved = await post(input, actor);
  assert.equal(saved.statusCode, 200);
  const originalPosition = await nats.store.head(subject);
  const read = nats.store.readStream.bind(nats.store);
  let demoted = false;
  nats.store.readStream = async function* demoteAfterGrantHistory(stream, from, deadline)
  {
    yield* read(stream, from, deadline);
    if (stream === subject && !demoted) {
      demoted = true;
      await demoteAdmin(actor);
    }
  };
  try {
    const response = await post(input, actor);
    assert.equal(demoted, true);
    assert.equal(response.statusCode, 403);
    const position = await nats.store.head(subject);
    assert.equal(position, originalPosition);
  } finally {
    nats.store.readStream = read;
  }
}
it('renews admin authority before returning a repeated command receipt',
  refusesDemotionDuringRepeatHistory);

/** Withhold the receipt when membership changes during the last position check. */
async function refusesDemotionDuringPositionChecks()
{
  const actor = 'position-admin';
  await createAdmin(actor);
  const input = await command(IntegrationExample.Assistant, 'helper');
  const head = nats.store.head.bind(nats.store);
  let demoted = false;
  nats.store.head = async function demoteDuringPositionCheck(stream, deadline)
  {
    const position = await head(stream, deadline);
    if (stream === IntegrationExample.ServerStream && deadline !== undefined && !demoted) {
      demoted = true;
      await demoteAdmin(actor);
    }
    return position;
  };
  try {
    const response = await post(input, actor);
    assert.equal(demoted, true);
    assert.equal(response.statusCode, 403);
    const position = await head(subject);
    assert.equal(position, input.expectedSequence);
  } finally {
    nats.store.head = head;
  }
}
it('refuses caller demotion between target position checks and append',
  refusesDemotionDuringPositionChecks);

type ReceiptIdentity = Partial<Pick<EventEnvelope,
  typeof IntegrationExample.SiloField | typeof IntegrationExample.PrincipalField>>;
const receiptIdentities: [string, ReceiptIdentity][] = [
  [IntegrationExample.SiloField, { silo: IntegrationExample.Other }],
  ['principal kind', { principal: { kind: MessageField.Agent, id: ActorId.Owner } }],
  ['principal id', { principal: { kind: MessageField.Human, id: AccessRole.Admin } }],
];

/** Reject a receipt with a substituted requester or installation. */
async function refusesChangedReceiptIdentity(_name: string, identity: ReceiptIdentity)
{
  const serverId = `receipt-${++counter}`;
  const serverData = { serverId, kind: IntegrationExample.Remote,
    locator: 'https://fixture.example.test/mcp', registeredBy: ActorId.Owner };
  await appendAndAuthorise({
    stream: `mcp-${serverId}`, type: IntegrationExample.Registered, data: serverData,
  });
  const prepared = await command(AssistantKind.Team, 'sales');
  const input = { ...prepared, expectedSequence: 0 };
  const url = path.replace(IntegrationExample.Server, serverId);
  const receiptSubject = grantStream(GrantResource.ToolServer, serverId);
  const appendCommand = nats.store.append.bind(nats.store);
  nats.store.append = async function appendWithChangedIdentity(command)
  {
    if (typeof command.event !== 'object' || command.event === null) {
      throw new Error('Expected a grant event object');
    }
    const changedEvent = { ...command.event, ...identity };
    const changedCommand = { ...command, event: changedEvent };
    return appendCommand(changedCommand);
  };
  try {
    const response = await post(input, ActorId.Owner, IntegrationExample.Origin, url);
    assert.equal(response.statusCode, 409);
    const rows = await history(nats.store, receiptSubject, identity.silo ?? IntegrationExample.Silo);
    assert.equal(rows.length, 1);
    const original = rows[0]!.event;
    const originalCheck = expect(original);
    originalCheck.toMatchObject(identity);
    assert.equal(original.commandId, input.commandId);
    assert.equal(original.subject, receiptSubject);
    assert.equal(original.type, SharedEvent.GrantGiven);
    const expectedData = { resourceType: GrantResource.ToolServer, resourceId: serverId,
      granteeId: 'sales', granteeKind: AssistantKind.Team, grantedBy: ActorId.Owner };
    const dataCheck = expect(original.data);
    dataCheck.toEqual(expectedData);
    const expectedPrincipal = identity.principal ?? { kind: MessageField.Human, id: ActorId.Owner };
    const principalCheck = expect(original.principal);
    principalCheck.toEqual(expectedPrincipal);
    assert.equal(original.silo, identity.silo ?? IntegrationExample.Silo);
  } finally {
    nats.store.append = appendCommand;
  }
}
it.each(receiptIdentities)('refuses an original receipt with a different %s only',
  refusesChangedReceiptIdentity);

/** Read long histories before the write deadline and then recheck the recipient. */
async function historyPrecedesCheckAndTargetChangeRefuses()
{
  const read = nats.store.readStream.bind(nats.store);
  const head = nats.store.head.bind(nats.store);
  let checking = false;
  let changed = false;
  nats.store.readStream = async function* observeHistory(stream, from, deadline)
  {
    if ([subject, IntegrationExample.ServerStream,
      IntegrationExample.MemberStream].includes(stream) && from === 1) {
      assert.equal(checking, false);
      assert.ok((deadline ?? 0) - performance.now() > 2000);
    }
    yield* read(stream, from, deadline);
  };
  nats.store.head = async function changeDuringCheck(stream, deadline)
  {
    if (stream === undefined && deadline !== undefined) {
      checking = true;
      assert.ok(deadline - performance.now() <= 2000);
      if (!changed) {
        changed = true;
        const record = { ...event('target-changed', IntegrationExample.MemberStream,
          IntegrationExample.MemberRemoved),
          silo: IntegrationExample.Silo, data: { memberId: ActorId.Bob, removedBy: ActorId.Owner } };
        const memberPosition = await head(IntegrationExample.MemberStream);
        const memberChange = { event: record, expectedSequence: memberPosition,
          historyChecked: true as const };
        await nats.store.append(memberChange);
      }
    }
    return head(stream, deadline);
  };
  try {
    const input = await command();
    const response = await post(input);
    assert.equal(response.statusCode, 409);
    const jsonCheck = expect(readFailure(response));
    jsonCheck.toEqual({ status: SessionFrame.Refused, reason: IntegrationExample.Changed });
    assert.equal(await head(subject), input.expectedSequence);
  } finally {
    nats.store.readStream = read;
    nats.store.head = head;
  }
}
it('reads histories before the short check and refuses a target changed during it',
  historyPrecedesCheckAndTargetChangeRefuses);
