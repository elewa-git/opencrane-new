/** @file Check who may see delegated work, child results and scheduled tasks in audit history. */

import assert from 'node:assert/strict';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { Client } from 'minio/dist/esm/minio.mjs';
import type { FastifyRequest, LightMyRequestResponse } from 'fastify';

import type { EventPayload } from '@opencrane/events-definitions/types';
import { sessionCookie, testAuthConfig } from '@opencrane/auth/testing/fixtures';
import { createStore } from '@opencrane/authz/client';
import { memberAuthorisation } from '@opencrane/authz/members';
import { databases, openfga } from '@opencrane/authz/testing';
import { natsFixture } from '@opencrane/event-store/testing';
import { getEventDefinition } from '@opencrane/events/event-lookup';
import { parseEventByType } from '@opencrane/events/parse';
import type { EventEnvelope } from '@opencrane/events-envelope/types';
import { envelope } from '@opencrane/event-store/model-event';
import { createLogger } from '@opencrane/observability';
import { auditResponseSchema, auditDetailSchema } from '@opencrane/protocol-record-history';
import { auditTrail, readAudit, readAuditDetail } from '@opencrane/projections/audit';
import { connectMemberFeed, pgDb } from '@opencrane/projections/postgres';
import { conversations } from '@opencrane/projections/conversations';
import { members } from '@opencrane/projections/members';
import { ProjectionRunner } from '@opencrane/projections/runner';
import { rebuildAuditProjection } from '@opencrane/projections/audit-rebuild';
import { memoryScopeId } from '@opencrane/projections/memory-keys';
import { memoryProjection } from '@opencrane/projections/memory';
import { sha256Hex } from '@opencrane/events-digest';
import { messageObjectSchema } from '@opencrane/protocol-json';
import { overviewReplySchema } from '@opencrane/protocol-organisation-overview';
import type { OverviewReply } from '@opencrane/protocol-organisation-overview/types';
import type { AuditRecord, AuditRow } from '@opencrane/protocol-record-history/types';

import { buildServer } from '../../../src/server.ts';
import { Reader, Principal, AuditEvent, Decision, AuditOutcome } from '../choices.ts';
import { AccessRole, WorkStatus, MessageField } from '../../conversations/examples.ts';

const serverSource = 'opencrane-server';
const memoryRecorded = 'memory.maintenance_recorded';
const nightlySource = 'opencrane-nightly';
const childPublished = 'conversation.child_result_published';
const conversationCreated = 'conversation.created';
const guestId = 'guest';
const knownMembers = [AccessRole.Owner, Reader.Admin, 'reviewer', guestId, 'child_reader'];
const accessDenied = 'access_denied';
const windowMissed = 'window_missed';
const sharedConversation = 'group';
const finalResult = 'final';
const interimResult = 'interim';
const conversationQuery = '?type=conversation';
const publicationId = 'publication';
const policyAllow = 'policy_allow';
const parentDecisionId = 'parent-decision';
const accessRemoved = 'access_removed';
const rootStopped = 'root_stopped';
const unavailable = 'unavailable';
const current = 'current';
const firstNight = '2026-10-15';
const person = 'person';
const memorySource = 'memory';

const Terminal = {
  Completed: 'completed',
  Cancelled: 'cancelled',
  Failed: 'failed',
} as const;
type TerminalOutcome = typeof Terminal[keyof typeof Terminal];

const Night = {
  Due: 'due',
  Missed: 'missed',
  Prepared: 'prepared',
  Refused: 'refused',
} as const;
type NightAction = typeof Night[keyof typeof Night];
type AuditPage = z.infer<typeof auditResponseSchema>;
type OverviewTask = OverviewReply['rows'][number];

const accessEvents = new Set<string>([AuditEvent.Joined, conversationCreated, AuditEvent.Removed]);
const actorName = z.string();
const eventActor = z.object({ actorId: actorName.optional() });
const eventAction = z.object({ action: z.string() });

/** Do not let a private reference appear in the raw error arguments either. */
function checkPrivateLogs()
{
  const errors = logLines.join('\n');
  assert.ok(!errors.includes(privateText));
}

/** Grant guest access to just the parent conversation. */
function memberRole(memberId: string)
{
  if (memberId === AccessRole.Owner)
    return AccessRole.Owner;
  if (memberId === guestId)
    return Reader.Member;
  return Reader.Admin;
}

/** Record why the nightly task could not start. */
function maintenanceReason(action: NightAction)
{
  if (action === Night.Refused)
    return accessDenied;
  if (action === Night.Missed)
    return windowMissed;
  return null;
}

/** Read a complete checked history page as the requested member. */
async function readPage(memberId: string, query: string = conversationQuery)
{
  const response = await list(memberId, query);
  return auditResponseSchema.parse(response.json());
}

/** Require projection replay to reproduce the entire page and its cursor. */
function checkReplay(before: LightMyRequestResponse, after: LightMyRequestResponse)
{
  const expected = auditResponseSchema.parse(before.json());
  const actual = auditResponseSchema.parse(after.json());
  assert.deepEqual(actual, expected);
}

/** Require at least one public row before checking its details. */
function firstRow(page: AuditPage)
{
  const row = page.rows[0];
  assert.ok(row);
  return row;
}

/** Require evidence for the saved record before looking at its private fields. */
function firstRecord(row: Pick<AuditRow, 'records'>)
{
  const record = row.records[0];
  assert.ok(record);
  return record;
}

/** Check the detail contract before reading the first item of evidence. */
function detailRecord(response: LightMyRequestResponse)
{
  const result = auditDetailSchema.parse(response.json());
  return firstRecord(result);
}

/** Select the decision even when a publication refers to the same turn. */
function isParentDecision(row: AuditRow)
{
  return row.id === parentDecisionId;
}

/** Match the publication whose visibility depends on both conversations. */
function isPublication(row: AuditRow)
{
  return row.id === publicationId;
}

/** Compare history entries and overview tasks by their public reference. */
function rowId(row: AuditRow | OverviewTask)
{
  return row.id;
}

/** Require two distinct entries across pages with the same event time. */
function checkDistinctPages(first: AuditPage, second: AuditPage)
{
  const rows = [...first.rows, ...second.rows];
  const ids = rows.map(rowId);
  const distinct = new Set(ids);
  assert.equal(distinct.size, 2);
}

/** Identify a routine action by its human owner. */
function byOwner(record: AuditRecord)
{
  return record.actor?.kind === person && record.actor.id === AccessRole.Owner;
}

/** Require the routine history to include the owner's action. */
function hasOwnerAction(row: AuditRow)
{
  return row.records.some(byOwner);
}

/** Compare evidence by its event even when two entries share a turn. */
function eventId(record: AuditRecord)
{
  return record.eventId;
}

const config = { ...testAuthConfig(), expectedOrgId: 'org-test' };
const privateText = 'private-report-child-title-and-storage-key-canary';
const modernDelegationExample = {
  version: 1, delegationId: 'child', rootId: 'root', rootTurnId: 'root-turn',
  rootThreadId: 'root-thread', assistantId: 'assistant', computerId: 'computer', generation: 1,
  conversationId: 'child', requesterId: AccessRole.Owner, payingGroupId: 'sales',
  parentTurnId: 'parent-turn', parentThreadId: 'parent-thread', turnId: 'child-turn',
  threadId: 'child-thread', spawnItemId: 'spawn', dataClass: 'private',
  scopes: { models: [], tools: [], resources: [], operations: [], destinations: [],
    connectionIds: [], profileIds: [] },
  computerAdmission: { eventId: 'admission', position: 1 },
} as const;
let nats: Awaited<ReturnType<typeof natsFixture>>;
let dbs: Awaited<ReturnType<typeof databases>>;
let fga: Awaited<ReturnType<typeof openfga>>;
let feed: Awaited<ReturnType<typeof connectMemberFeed>>;
let app: ReturnType<typeof buildServer>;
let runner: ProjectionRunner;
const memory = memoryProjection({ decrypt: refuseDecrypt });
let db: ReturnType<typeof pgDb>;
let auth: ReturnType<typeof memberAuthorisation>;
const logLines: string[] = [];

/** Catch any attempt to decrypt private memory during an audit read. */
function refuseDecrypt(): never
{
  throw new Error('Audit reads must not decrypt memory');
}

/** Issue a short session for the requested audit reader. */
function headers(memberId: string)
{
  const now = Math.floor(Date.now() / 1000);
  const session = { sub: memberId, orgId: 'org-test', roles: [], authTime: now, exp: now + 600 };
  return { cookie: sessionCookie(config, session).cookie };
}

/** Attach the expected principal and update permissions for each access change. */
async function append(subject: string, type: string, data: EventPayload, id: string)
{
  let event: EventEnvelope;
  const task = type.startsWith('delegation.') || type.startsWith('routine.');
  if (task) {
    const actorId = eventActor.parse(data).actorId ?? serverSource;
    const parsed = parseEventByType({ id, commandId: id, type, subject, silo: 'test', data,
      source: serverSource, time: '2026-10-15T12:00:00Z',
      principal: { kind: actorId === serverSource ? Principal.System : Principal.Human, id: actorId },
      correlation: { conversation: privateText, turn: privateText } });
    if (!parsed.success)
      throw new Error('Invalid delegation fixture');
    event = parsed.event;
  } else {
    event = envelope('test', subject, type, data, `${privateText}-${id}`);
  }
  event.id = id;
  event.time = '2026-10-15T12:00:00Z';
  if (!task) {
    event.principal = { kind: Principal.Human, id: AccessRole.Owner };
  }
  if (type === memoryRecorded) {
    const action = eventAction.parse(data).action;
    const scheduler = action === Night.Due || action === Night.Missed;
    event.source = scheduler ? nightlySource : serverSource;
    event.principal = scheduler ? { kind: Principal.System, id: 'nightly-memory' } :
      { kind: Principal.System, id: serverSource };
    event.correlation = { request: privateText, permit: privateText,
      approval: privateText, conversation: privateText, turn: privateText };
  }
  if (type === AuditEvent.Joined)
    event.principal = { kind: Principal.Human, id: subject.slice(7) };
  if (type === childPublished) {
    event.source = serverSource;
    event.correlation = { request: privateText, conversation: privateText,
      turn: privateText, permit: privateText, approval: privateText };
  }
  const expectedSequence = await nats.store.head(subject);
  const saved = await nats.store.append({ event, expectedSequence });
  assert.equal(saved.status, WorkStatus.Appended, JSON.stringify(saved));
  if (accessEvents.has(type)) {
    await auth.handler.handle(event, db);
  }
  return event;
}

/** Create separate grants for parent and child conversations and start the audit routes. */
async function setup()
{
  logLines.length = 0;
  nats = await natsFixture();
  dbs = await databases();
  fga = await openfga();
  db = pgDb(dbs.queue);
  auth = memberAuthorisation(await createStore(fga.apiUrl, 'test'));
  runner = new ProjectionRunner(db, nats.store,
    createLogger('audit-child-publication-test', { level: 'silent' }));
  await runner.initialise(members);
  await runner.initialise(conversations);
  await runner.initialise(auditTrail);
  await runner.initialise(memory);
  for (const memberId of knownMembers) {
    const role = memberRole(memberId);
    await append(`member-${memberId}`, AuditEvent.Invited, {
      memberId, role, invitationId: `invite-${memberId}`, invitedBy: AccessRole.Owner,
      email: `${memberId}@example.test`,
      invitedIdentity: { issuer: config.issuerUrl, sub: memberId },
      expiresAt: '2030-01-01T00:00:00Z',
    }, `invite-${memberId}`);
    await append(`member-${memberId}`, AuditEvent.Joined, {
      memberId, role, invitationId: `invite-${memberId}`,
      email: `${memberId}@example.test`, displayName: memberId,
      identity: { issuer: config.issuerUrl, sub: memberId },
    }, `join-${memberId}`);
  }
  const ownership = envelope('test', 'ownership-test', 'ownership.seeded', {
    ownerIds: [AccessRole.Owner],
  });
  await nats.seed([ownership]);
  await auth.handler.handle(ownership, db);
  await append('conversation-parent', conversationCreated, {
    conversationId: 'parent', createdBy: AccessRole.Owner, mode: sharedConversation,
      participantIds: [AccessRole.Owner, guestId],
  }, 'parent-created');
  await append('conversation-child', conversationCreated, {
    conversationId: 'child', createdBy: Reader.Admin, mode: sharedConversation,
    participantIds: [Reader.Admin, 'child_reader'],
  }, 'child-created');
  await runner.run(members);
  await runner.run(conversations);
  await runner.run(auditTrail);
  await runner.run(memory);
  feed = await connectMemberFeed(String(dbs.queue.options.connectionString));
  assert.equal(await feed.memberId('test', config.issuerUrl, AccessRole.Owner), AccessRole.Owner);
  assert.equal((await auth.check(AccessRole.Owner, Reader.Admin)).allowed, true);
  assert.equal((await auth.check(Reader.Admin, Reader.Admin)).allowed, true);

  /** Catch any attempt to scan a file during a read. */
  function unusedScan(): Promise<never>
  {
    return Promise.reject(new Error('The asset scanner must not start on a read'));
  }
  const shared = { silo: 'test', store: nats.store, db, feed, binding: auth.binding };
  const objects = new Client({ endPoint: '127.0.0.1' });
  app = buildServer(config, { audit: shared, memory: shared, memberReads: shared,
    files: { ...shared, objects, scan: unusedScan } });

  /** Observe errors before serialisation can hide a private value from the check. */
  function captureErrors(request: FastifyRequest)
  {
    const errors = vi.spyOn(request.log, 'error');

    /** Inspect every original log argument before the logger can remove sensitive fields. */
    function recordError()
    {
      logLines.push(JSON.stringify(errors.mock.lastCall));
    }

    errors.mockImplementation(recordError);
    return Promise.resolve();
  }
  app.addHook('onRequest', captureErrors);
}

/** Close the HTTP server before releasing its projections and permission store. */
async function cleanup()
{
  vi.restoreAllMocks();
  await app?.close();
  await feed?.close();
  await fga?.close();
  await dbs?.close();
  await nats?.close();
}
beforeEach(setup, 120_000);
afterEach(cleanup);

/** Record a final or interim result without granting access to the child conversation. */
async function publish(id: string, withResult = true)
{
  const data = {
    conversationId: 'parent', childConversationId: 'child', publishedBy: AccessRole.Owner,
    publicationKind: withResult ? finalResult : interimResult,
    ...(withResult ? { resultEventId: 'child-result', resultPosition: 2, turnId: 'turn' } : {}),
    reviewDigest: 'a'.repeat(64), contentType: MessageField.Text,
    utterance: privateText,
  };
  await append('conversation-parent', childPublished, data, id);
  await runner.run(auditTrail);
}

/** List the records that a particular caller can see. */
async function list(memberId: string, query: string = conversationQuery)
{
  return app.inject({ url: `/api/org/history${query}`, headers: headers(memberId) });
}

/** Fetch one public history reference with the requested reader’s session. */
async function detail(memberId: string, id: string)
{
  return app.inject({ url: `/api/org/history/${id}`, headers: headers(memberId) });
}

/** Show only the side of a publication the caller may inspect, even on a direct request. */
async function publicationPrivacy()
{
  await publish(publicationId);
  const before = await nats.store.head();
  const appends = vi.spyOn(nats.store, 'append');
  const readers: [string, string, string][] = [
    [AccessRole.Owner, 'parent', 'child'], [Reader.Admin, 'child', 'parent'],
  ];
  for (const [memberId, visibleId, hiddenId] of readers) {
    const response = await list(memberId);
    assert.equal(response.statusCode, 200, response.body);
    assert.ok(!response.body.includes(privateText));
    assert.ok(response.body.includes(visibleId));
    assert.ok(!response.body.includes(`"${hiddenId}"`));
    const page = auditResponseSchema.parse(response.json());
    const publications = page.rows.filter(isPublication);
    assert.equal(publications.length, 1);
    assert.equal(page.rows[0]?.requestId, undefined);
    assert.equal(page.rows[0]?.permitId, undefined);
    const shown = await detail(memberId, publicationId);
    assert.equal(shown.statusCode, 200, shown.body);
    assert.ok(!shown.body.includes(privateText));
    assert.ok(shown.body.includes(visibleId));
    assert.ok(!shown.body.includes(`"${hiddenId}"`));
    const record = detailRecord(shown);
    assert.equal(record.type, childPublished);
    const evidence = expect(record);
    evidence.not.toHaveProperty('assetCount');
    if (memberId === AccessRole.Owner) {
      const recordCheck = expect(record);
      recordCheck.toMatchObject({ parentConversationId: 'parent',
        taskHref: '/workspace?conversation=parent' });
      assert.equal(record.childConversationId, undefined);
      assert.equal(record.resultEventId, undefined);
    } else {
      const recordCheck = expect(record);
      recordCheck.toMatchObject({ childConversationId: 'child',
        resultEventId: 'child-result' });
      assert.equal(record.parentConversationId, undefined);
      assert.equal(record.taskHref, undefined);
    }
  }
  assert.equal((await auth.conversation(AccessRole.Owner, 'child', 'read')).allowed, false);
  const childHistory = await app.inject({ url: '/api/conversations/child/history',
    headers: headers(AccessRole.Owner) });
  assert.equal(childHistory.statusCode, 403);
  const childAsset = await app.inject({
    url: '/api/conversations/child/files/view?path=uploads/child/file/report.txt',
    headers: headers(AccessRole.Owner),
  });
  assert.equal(childAsset.statusCode, 403);
  assert.ok(!childAsset.body.includes(privateText));
  const restricted = await detail('reviewer', publicationId);
  assert.equal(restricted.statusCode, 200);
  const stub = detailRecord(restricted);
  assert.equal(stub.parentConversationId, undefined);
  assert.equal(stub.childConversationId, undefined);
  assert.equal(stub.resultEventId, undefined);
  assert.equal(stub.publicationKind, undefined);
  assert.equal(stub.actor, undefined);
  assert.equal(stub.taskHref, undefined);
  checkPrivateLogs();
  assert.equal(await nats.store.head(), before);
  assert.equal(appends.mock.calls.length, 0);
}

it('shows only independently permitted publication facts and a parent task link',
  publicationPrivacy);

/** Keep a publication distinct from the parent decision that shares its turn. */
async function matchingTurn()
{
  await publish(publicationId);
  await append('decision-parent', AuditEvent.DecisionRecorded, {
    requestId: 'parent-request', requesterId: guestId, conversationId: 'parent',
    turnId: 'turn', route: 'mcp', outcome: Decision.Allow, reason: policyAllow,
    contextDigest: '0'.repeat(64),
  }, parentDecisionId);
  await runner.run(auditTrail);
  assert.equal((await auth.conversation(guestId, 'parent', 'read')).allowed, true);
  assert.equal((await auth.conversation(guestId, 'child', 'read')).allowed, false);

  const projected = await readAudit(db, 'test', {
    conversationId: 'parent', requesterId: guestId,
  });
  const decision = projected.rows.find(isParentDecision);
  assert.ok(decision);
  const decisionEvents = decision.records.map(eventId);
  assert.deepEqual(decisionEvents, [parentDecisionId]);
  const publication = await readAuditDetail(db, 'test', publicationId, { limit: 1 });
  assert.ok(publication);
  const publicationEvents = publication.records.map(eventId);
  assert.deepEqual(publicationEvents, [publicationId]);
  assert.equal(publication?.nextBefore, undefined);
  const publicationContinuation = await readAuditDetail(db, 'test', publicationId, {
    before: firstRecord(publication).position, limit: 1,
  });
  assert.deepEqual(publicationContinuation?.records, []);

  const history = await app.inject({ url: '/api/conversations/parent/history',
    headers: headers(guestId) });
  assert.equal(history.statusCode, 200, history.body);
  assert.ok(!history.body.includes('child'));
  const page = auditResponseSchema.parse(history.json());
  const parent = page.rows.find(isParentDecision);
  assert.equal(parent?.records.length, 1);

  const detailResponse = await detail(AccessRole.Owner, parentDecisionId);
  assert.equal(detailResponse.statusCode, 200, detailResponse.body);
  const detailPage = auditDetailSchema.parse(detailResponse.json());
  const events = detailPage.records.map(eventId);
  assert.deepEqual(events, [parentDecisionId]);
}

it('keeps a child publication out of a parent reader’s matching turn',
  matchingTurn);

/** Hide a child reference even when an old projection incorrectly links it to the parent. */
async function oldPublication()
{
  await publish(publicationId);
  // Model an older projection that linked the publication to the parent reader.
  await db.query(`UPDATE audit_entries SET requester_id = $1
    WHERE silo = $2 AND event_id = $3`, [guestId, 'test', publicationId]);
  const projected = await readAudit(db, 'test', {
    conversationId: 'parent', requesterId: guestId,
  });
  assert.equal(projected.rows.length, 1);
  const responseCheck = expect(projected.rows[0]?.records[0]);
  responseCheck.toMatchObject({
    childConversationId: 'child', resultEventId: 'child-result',
  });
  assert.equal((await auth.conversation(guestId, 'parent', 'read')).allowed, true);
  assert.equal((await auth.conversation(guestId, 'child', 'read')).allowed, false);

  const response = await app.inject({
    url: '/api/conversations/parent/history', headers: headers(guestId),
  });
  assert.equal(response.statusCode, 200, response.body);
  assert.ok(!response.body.includes('"childConversationId":"child"'));
  assert.ok(!response.body.includes('child-result'));
  const page = auditResponseSchema.parse(response.json());
  assert.equal(page.rows.length, 1);
  assert.equal(page.rows[0]?.id, publicationId);
  const responseCheckAgain = expect(page.rows[0]?.records[0]);
  responseCheckAgain.toMatchObject({ parentConversationId: 'parent' });
  assert.equal(page.rows[0]?.records[0]?.childConversationId, undefined);
  assert.equal(page.rows[0]?.records[0]?.resultEventId, undefined);
}

it('hides child references when a publication reaches parent conversation history',
  oldPublication);

/** Report a safe service failure when reading a publication fails. */
async function failedPublication()
{
  await publish(publicationId);
  const read = vi.spyOn(db, 'query');
  read.mockRejectedValueOnce(new Error(privateText));
  const response = await list(AccessRole.Owner);
  assert.equal(response.statusCode, 503);
  assert.equal(response.body, '{"status":"unavailable"}');
  checkPrivateLogs();
}

it('returns a fixed error and logs no private publication text after a failed read',
  failedPublication);

/** Reject altered evidence and leave the original publication unchanged. */
async function invalidPublication()
{
  await publish(publicationId);
  const saved = (await nats.store.readEvent(await nats.store.head())).event;
  const publicationData = messageObjectSchema.parse(saved.data);
  const invalidEvents: EventEnvelope[] = [
    { ...saved, source: 'other' },
    { ...saved, subject: 'conversation-child' },
    { ...saved, principal: { kind: Principal.Human, id: Reader.Admin } },
    { ...saved, data: { ...publicationData, publishedBy: Reader.Admin } },
    { ...saved, data: { ...publicationData, publicationKind: AuditOutcome.Unknown } },
  ];
  for (const event of invalidEvents) {
    const eventCheck = expect(auditTrail.apply(db, event, 999));
    await eventCheck.rejects.toThrow('Invalid publication audit event');
  }
  checkPrivateLogs();
  const history = await list(AccessRole.Owner);
  assert.equal(history.statusCode, 200, history.body);
  assert.equal(auditResponseSchema.parse(history.json()).rows.length, 1);
}

it('rejects altered publication sources and payloads without logging private text',
  invalidPublication);

/** Preserve both page positions and the absence of a result on an interim publication. */
async function publicationReplay()
{
  await publish(publicationId);
  await auditTrail.apply(db, (await nats.store.readEvent(await nats.store.head())).event,
    await nats.store.head());
  await publish('publication-two', false);
  const first = await list(AccessRole.Owner, '?type=conversation&limit=1');
  assert.equal(first.statusCode, 200, first.body);
  const firstPage = auditResponseSchema.parse(first.json());
  assert.equal(firstPage.rows.length, 1);
  const second = await list(AccessRole.Owner, `?type=conversation&limit=1&before=${firstPage.nextBefore}`);
  const secondPage = auditResponseSchema.parse(second.json());
  assert.equal(secondPage.rows.length, 1);
  checkDistinctPages(firstPage, secondPage);
  const before = await list(AccessRole.Owner);
  const appends = vi.spyOn(nats.store, 'append');
  await rebuildAuditProjection(db, nats.store,
    createLogger('audit-child-publication-replay', { level: 'silent' }), { verify: true });
  const after = await list(AccessRole.Owner);
  checkReplay(before, after);
  assert.equal(appends.mock.calls.length, 0);
  assert.ok(!after.body.includes(privateText));
  const latest = await detail(AccessRole.Owner, 'publication-two');
  const interim = auditDetailSchema.parse(latest.json());
  assert.equal(interim.records[0]?.resultEventId, undefined);
  assert.equal(interim.records[0]?.status, AuditOutcome.Recorded);
}

it('keeps one row across duplicate publication and replay, with stable position paging',
  publicationReplay);

/** Recheck the reader’s membership when following a saved publication cursor. */
async function removedPublisher()
{
  await publish(publicationId);
  const old = await readPage(Reader.Admin);
  assert.equal(old.rows.length, 1);
  await append('member-admin', AuditEvent.Removed, {
    memberId: Reader.Admin, removedBy: AccessRole.Owner, reason: accessRemoved,
  }, 'remove-admin');
  const response = await detail(Reader.Admin, publicationId);
  assert.equal(response.statusCode, 403);
  assert.ok(!response.body.includes(privateText));
  const continued = await list(Reader.Admin,
    `?type=conversation&before=${firstRecord(firstRow(old)).position}`);
  assert.equal(continued.statusCode, 403);
}

it('refuses detail after membership removal even with an old cursor',
  removedPublisher);

type DelegationStartOverrides = {
  rootId?: string;
  assistantId?: string;
  generation?: number;
};

/** Tie an audit example to a delegation and its optional parent. */
async function delegation(id: string, conversationId: string, parentDelegationId?: string,
  overrides: DelegationStartOverrides = {})
{
  const data = { ...modernDelegationExample, delegationId: id, conversationId,
    rootId: 'private-root', assistantId: 'private-assistant',
    parentDelegationId, turnId: `${id}-turn`, threadId: `${id}-thread`,
    computerAdmission: { eventId: `${id}-admission`, position: 2 }, ...overrides };
  await append(`delegation-${id}`, 'delegation.started', data, `${id}-start`);
}

/** Attach a terminal outcome to the task independently of its cost. */
async function finishDelegation(id: string, outcome: TerminalOutcome)
{
  const data = { version: 1, delegationId: id, outcome,
    ...(outcome === Terminal.Cancelled ? { reason: rootStopped } : {}),
    terminalEvidence: { eventId: `${id}-terminal`, position: 3 },
    resultReference: { eventId: `${id}-private-result`, position: 4 } };
  await append(`delegation-${id}`, 'delegation.completed', data, `${id}-outcome`);
  await runner.run(auditTrail);
}

/** Keep the final state of a delegated task separate from its unsettled cost. */
async function separateCosts()
{
  await delegation('parent-task', 'parent');
  await delegation('child-task', 'child', 'parent-task');
  await finishDelegation('child-task', Terminal.Completed);
  const first = await list(Reader.Admin, '?type=delegation');
  assert.equal(first.statusCode, 200, first.body);
  const task = firstRow(auditResponseSchema.parse(first.json()));
  const completed = firstRecord(task);
  const completedCheck = expect(completed);
  completedCheck.toMatchObject({ executionOutcome: Terminal.Completed, moneyStatus: unavailable,
    effectStatus: unavailable,
    joinStatus: current, delegationId: 'child-task', startEventId: 'child-task-start',
    taskHref: '/workspace?conversation=child' });
  assert.ok(completed.startPosition);
  assert.ok(completed.startPosition > 0);
  const linkedDetail = await detail(Reader.Admin, task.id);
  assert.equal(linkedDetail.statusCode, 200, linkedDetail.body);
  assert.ok(!first.body.includes(privateText));
  assert.ok(!first.body.includes('private-result'));
  for (const [id, outcome] of [['failed-task', Terminal.Failed], ['stopped-task',
    Terminal.Cancelled]] as const) {
    await delegation(id, 'child');
    await finishDelegation(id, outcome);
    const response = await detail(Reader.Admin, `${id}-outcome`);
    const record = detailRecord(response);
    assert.equal(record.executionOutcome, outcome);
    if (outcome === Terminal.Cancelled)
      assert.equal(record.executionReason, rootStopped);
    assert.equal(record.moneyStatus, unavailable);
  }
}

it('keeps execution and unresolved money separate across terminal outcomes',
  separateCosts);

/** Allow only a neutral placeholder for a conversation outside the reader’s access. */
async function childPlaceholder()
{
  await delegation('parent-task', 'parent');
  await delegation('child-task', 'child', 'parent-task');
  await finishDelegation('child-task', Terminal.Failed);
  const parentOnly = await detail(AccessRole.Owner, 'child-task-outcome');
  const parentList = await list(AccessRole.Owner, '?type=delegation');
  assert.ok(!parentList.body.includes('"delegationId":"child-task"'));
  assert.ok(!parentList.body.includes('private-assistant'));
  const parentRecord = detailRecord(parentOnly);
  assert.equal(parentRecord.delegationAccess, 'restricted');
  assert.equal(parentRecord.startEventId, undefined);
  assert.ok(!parentOnly.body.includes('"delegationId":"child-task"'));
  assert.ok(!parentOnly.body.includes('private-assistant'));
  const childOnly = await detail(Reader.Admin, 'child-task-outcome');
  const childRecord = detailRecord(childOnly);
  assert.equal(childRecord.delegationId, 'child-task');
  assert.equal(childRecord.parentDelegationId, undefined);
  assert.equal(childRecord.rootId, undefined);
  assert.equal(childRecord.taskHref, '/workspace?conversation=child');
  const neither = await detail('reviewer', 'child-task-outcome');
  const neitherRecord = detailRecord(neither);
  assert.equal(neitherRecord.delegationAccess, 'restricted');
  assert.ok(!neither.body.includes('"delegationId":"child-task"'));
  checkPrivateLogs();
}

it('shows one neutral child placeholder unless its own conversation is readable',
  childPlaceholder);

/** Look up a delegation by its public reference without revealing a restricted identifier. */
async function publicDelegation()
{
  await delegation('parent-task', 'parent');
  await delegation('child-task', 'child', 'parent-task');
  await finishDelegation('child-task', Terminal.Completed);

  for (const memberId of [AccessRole.Owner, Reader.Admin]) {
    const listed = await list(memberId, '?type=delegation');
    assert.equal(listed.statusCode, 200, listed.body);
    const listedPage = auditResponseSchema.parse(listed.json());
    assert.equal(listedPage.rows.length, 1);
    const publicId = firstRow(listedPage).id;
    assert.match(publicId, /^[a-f0-9]{64}$/u);
    assert.notEqual(publicId, 'child-task-outcome');

    const found = await list(memberId, `?type=delegation&reference=${publicId}`);
    assert.equal(found.statusCode, 200, found.body);
    const foundPage = auditResponseSchema.parse(found.json());
    assert.deepEqual(foundPage.rows, listedPage.rows);
    const shown = await detail(memberId, publicId);
    assert.equal(shown.statusCode, 200, shown.body);
    assert.equal(auditDetailSchema.parse(shown.json()).id, publicId);
    if (memberId === AccessRole.Owner) {
      assert.ok(!found.body.includes('child-task'));
      assert.ok(!shown.body.includes('child-task'));
    }
  }
}

it('finds delegation rows by their returned public id without revealing restricted ids',
  publicDelegation);

/** Withhold the task link when the parent is missing or the saved roots disagree. */
async function missingAncestry()
{
  await delegation('missing-child', 'child', 'missing-parent');
  await finishDelegation('missing-child', Terminal.Completed);
  const missing = await detail(Reader.Admin, 'missing-child-outcome');
  assert.equal(missing.statusCode, 200, missing.body);
  const missingRecord = detailRecord(missing);
  assert.equal(missingRecord.joinStatus, unavailable);
  assert.equal(missingRecord.taskHref, undefined);
  assert.equal(missingRecord.startEventId, undefined);

  const mismatches: { name: string; overrides: DelegationStartOverrides }[] = [
    { name: 'root', overrides: { rootId: 'different-root' } },
    { name: 'assistant', overrides: { assistantId: 'different-assistant' } },
    { name: 'generation', overrides: { generation: 2 } },
  ];
  for (const mismatch of mismatches) {
    const parentId = `${mismatch.name}-parent`;
    const childId = `${mismatch.name}-child`;
    await delegation(parentId, 'parent', undefined, mismatch.overrides);
    await delegation(childId, 'child', parentId);
    await finishDelegation(childId, Terminal.Completed);
    const response = await detail(Reader.Admin, `${childId}-outcome`);
    assert.equal(response.statusCode, 200, response.body);
    const record = detailRecord(response);
    assert.equal(record.joinStatus, unavailable);
    assert.equal(record.taskHref, undefined);
    assert.equal(record.startEventId, undefined);
  }
}

it('leaves a saved child unavailable when its parent is missing or has different ancestry',
  missingAncestry);

/** Page simultaneous outcomes once each and keep a missing start unavailable. */
async function missingStart()
{
  await finishDelegation('orphan', Terminal.Completed);
  await delegation('parent-task', 'parent');
  await delegation('child-task', 'child', 'parent-task');
  await finishDelegation('child-task', Terminal.Cancelled);
  const first = await list(Reader.Admin, '?type=delegation&limit=1');
  const page = auditResponseSchema.parse(first.json());
  const second = await list(Reader.Admin, `?type=delegation&limit=1&before=${page.nextBefore}`);
  const secondPage = auditResponseSchema.parse(second.json());
  checkDistinctPages(page, secondPage);
  const orphan = await detail(Reader.Admin, 'orphan-outcome');
  const record = detailRecord(orphan);
  assert.equal(record.joinStatus, unavailable);
  assert.equal(record.taskHref, undefined);
}

it('keeps missing delegation joins unavailable and two equal-time outcomes stable',
  missingStart);

/** Replay a repeated delegation without saving a new event or scheduling more work. */
async function delegationReplay()
{
  await delegation('child-task', 'child');
  await finishDelegation('child-task', Terminal.Completed);
  const position = await nats.store.head();
  const saved = await nats.store.readEvent(position);
  await auditTrail.apply(db, saved.event, position);
  const before = await list(Reader.Admin, '?type=delegation');
  assert.equal(auditResponseSchema.parse(before.json()).rows.length, 1);
  const appendSpy = vi.spyOn(nats.store, 'append');
  await rebuildAuditProjection(db, nats.store,
    createLogger('delegation-replay', { level: 'silent' }), { verify: true });
  const after = await list(Reader.Admin, '?type=delegation');
  checkReplay(before, after);
  assert.equal(appendSpy.mock.calls.length, 0);
}

it('deduplicates delegation delivery and replays without work or extra appends',
  delegationReplay);

/** Refuse both details and continuation pages after removing the administrator. */
async function removedAdmin()
{
  await delegation('child-task', 'child');
  await finishDelegation('child-task', Terminal.Failed);
  const page = await readPage(Reader.Admin, '?type=delegation');
  await append('member-admin', AuditEvent.Removed, {
    memberId: Reader.Admin, removedBy: AccessRole.Owner, reason: accessRemoved,
  }, 'remove-admin-delegation');
  const detailResponse = await detail(Reader.Admin, firstRow(page).id);
  const continuation = await list(Reader.Admin,
    `?type=delegation&before=${firstRecord(firstRow(page)).position}`);
  assert.equal(detailResponse.statusCode, 403);
  assert.equal(continuation.statusCode, 403);
  assert.ok(!detailResponse.body.includes(privateText));
}

it('refuses a removed admin on delegation pages and details',
  removedAdmin);

/** Refuse unexpected delegation fields without including them in logs or replies. */
async function invalidDelegation()
{
  await delegation('child-task', 'child');
  const saved = (await nats.store.readEvent(await nats.store.head())).event;
  const changed = { ...saved, data: { ...messageObjectSchema.parse(saved.data),
    resultText: privateText } };
  const changedCheck = expect(auditTrail.apply(db, changed, 999));
  await changedCheck.rejects.toThrow('Invalid delegation audit event');
  checkPrivateLogs();
  const responseCheck = expect((await list(Reader.Admin, '?type=delegation')).body);
  responseCheck.not.toContain(privateText);
}

it('rejects altered delegation evidence without echoing private fields',
  invalidDelegation);

/** Skip older delegation examples that cannot prove a modern task relationship. */
async function legacyDelegation()
{
  const legacy = envelope('test', 'delegation-old', 'delegation.started', {
    delegationId: 'old', parentComputerId: 'parent', childComputerId: 'child',
    rootBudgetId: 'budget',
  });
  await auditTrail.apply(db, legacy, 999);
  const response = await list(Reader.Admin, '?type=delegation');
  assert.equal(auditResponseSchema.parse(response.json()).rows.length, 0);
}

it('leaves older delegation formats out of modern history',
  legacyDelegation);

const scopeId = memoryScopeId('test', person, AccessRole.Owner);
const nightReferenceByDate: Record<string, string> = {
  [firstNight]: '7f6a9d0e4c329b817f6a9d0e4c329b81',
  '2026-10-16': '8c2d4a6e5f109b738c2d4a6e5f109b73',
};

/** Derive the same private night reference available to an informed reader. */
function deterministicNightId(memberId: string, date: string): string
{
  const memberScope = memoryScopeId('test', person, memberId);
  const fields = JSON.stringify(['test', memberScope, date]);
  return sha256Hex(fields);
}

/** Record one stage of a nightly task with private inputs for the redaction checks. */
async function maintenance(id: string, action: NightAction, date: string = firstNight)
{
  const reason = maintenanceReason(action);
  const data = {
    scopeId, nightId: deterministicNightId(AccessRole.Owner, date),
    scopeKind: person, publicReference: nightReferenceByDate[date],
    batchKey: 'b'.repeat(64), inputRevision: 'c'.repeat(64), date, bindingRevision: 1,
    memberId: AccessRole.Owner, acceptedCapCents: 100,
    intendedAt: `${date}T02:00:00.000Z`, selectedAt: `${date}T02:01:00.000Z`,
    inputRefs: [
      { memoryId: `corrected-${privateText}`, revision: 2, expiresAt: null, position: 1 },
      { memoryId: `forgotten-${privateText}`, revision: 3, expiresAt: null, position: 2 },
    ], action, reason,
    ...(action === Night.Prepared ? { rootId: 'd'.repeat(64), model: 'model',
      providerId: 'provider' } : {}),
  };
  await append(`scope-${scopeId}`, memoryRecorded, data, id);
  await runner.run(auditTrail);
  await runner.run(memory);
}

/** Keep nightly input references private and give only the owner a usable task link. */
async function nightPrivacy()
{
  const originalNightId = deterministicNightId(AccessRole.Owner, firstNight);
  await maintenance(originalNightId, Night.Prepared);
  const owner = await list(AccessRole.Owner, '?type=memory');
  const admin = await list(Reader.Admin, '?type=memory');
  const overview = await app.inject({ url: '/api/org/overview', headers: headers(Reader.Admin) });
  assert.equal(owner.statusCode, 200);
  assert.equal(admin.statusCode, 200);
  assert.equal(overview.statusCode, 200);
  assert.ok(!owner.body.includes(privateText));
  assert.ok(!admin.body.includes(privateText));
  const ownerRow = firstRow(auditResponseSchema.parse(owner.json()));
  const adminRow = firstRow(auditResponseSchema.parse(admin.json()));
  assert.equal(ownerRow.id, nightReferenceByDate[firstNight]);
  assert.equal(ownerRow.records[0]?.taskHref, `/api/memory/${scopeId}/maintenance`);
  const taskHref = firstRecord(ownerRow).taskHref;
  assert.ok(taskHref);
  const ownStatus = await app.inject({ url: taskHref,
    headers: headers(AccessRole.Owner) });
  assert.equal(ownStatus.statusCode, 200, ownStatus.body);
  assert.ok(ownStatus.body.includes('binding'));
  assert.equal(adminRow.records[0]?.taskHref, undefined);
  assert.ok(!admin.body.includes(scopeId));
  assert.ok(!admin.body.includes(AccessRole.Owner));
  assert.ok(!admin.body.includes('d'.repeat(64)));

  for (const knownMember of knownMembers) {
    const candidateNightId = deterministicNightId(knownMember, firstNight);
    assert.ok(!admin.body.includes(candidateNightId));
    assert.ok(!overview.body.includes(candidateNightId));
  }
  const commandDigest = sha256Hex(originalNightId);
  assert.ok(!admin.body.includes(commandDigest));
  assert.equal(ownerRow.outcome, AuditOutcome.Unknown);
  assert.equal(ownerRow.records[0]?.amountCents, undefined);
  assert.equal(ownerRow.records[0]?.maintenanceAllowanceCents, 100);
  const responseCheck = expect((await detail(Reader.Admin, ownerRow.id)).body);
  responseCheck.not.toContain(scopeId);
  assert.equal((await detail(Reader.Admin, originalNightId)).statusCode, 404);
  const byPrivateId = await readPage(Reader.Admin, `?reference=${originalNightId}`);
  assert.deepEqual(byPrivateId.rows, []);
  const ownDetail = await detail(AccessRole.Owner, ownerRow.id);
  assert.ok(!ownDetail.body.includes(privateText));
  const position = await nats.store.head();
  const saved = await nats.store.readEvent(position);
  await auditTrail.apply(db, saved.event, position);
  const replayed = await readPage(AccessRole.Owner, '?type=memory');
  assert.equal(replayed.rows.length, 1);
  const appendSpy = vi.spyOn(nats.store, 'append');
  await rebuildAuditProjection(db, nats.store,
    createLogger('maintenance-replay', { level: 'silent' }), { verify: true });
  const rebuilt = await list(AccessRole.Owner, '?type=memory');
  checkReplay(owner, rebuilt);
  assert.equal(appendSpy.mock.calls.length, 0);
  checkPrivateLogs();
}

it('shows one safe nightly row and checks the personal task link',
  nightPrivacy);

/** Follow two nights with equal timestamps in saved order before and after replay. */
async function nightPaging()
{
  await maintenance('night-old', Night.Missed);
  await maintenance('night-new', Night.Prepared, '2026-10-16');
  const first = await readPage(AccessRole.Owner, '?type=memory&limit=1');
  const second = await readPage(AccessRole.Owner,
    `?type=memory&limit=1&before=${first.nextBefore}`);
  const ids = [first.rows[0]?.id, second.rows[0]?.id];
  assert.deepEqual(ids, [nightReferenceByDate['2026-10-16'],
    nightReferenceByDate[firstNight]]);
  await rebuildAuditProjection(db, nats.store,
    createLogger('maintenance-page-replay', { level: 'silent' }), { verify: true });
  const rebuilt = await readPage(AccessRole.Owner, '?type=memory&limit=2');
  const rebuiltIds = rebuilt.rows.map(rowId);
  assert.deepEqual(rebuiltIds, ids);
}

it('keeps equal-time memory pages in saved order after rebuilding',
  nightPaging);

/** Reject maintenance events with the wrong actor kind or service identity. */
async function spoofedActor()
{
  await maintenance('valid-night', Night.Due);
  const saved = (await nats.store.readEvent(await nats.store.head())).event;
  const spoofedKind = { ...saved, id: 'spoofed-kind',
    principal: { kind: Principal.Human, id: 'nightly-memory' } };
  const spoofedKindCheck = expect(auditTrail.apply(db, spoofedKind, 999));
  await spoofedKindCheck.rejects.toThrow('Invalid maintenance audit event');
  const spoofedId = { ...saved, id: 'spoofed-id',
    principal: { kind: Principal.System, id: Reader.Admin } };
  const spoofedIdCheck = expect(auditTrail.apply(db, spoofedId, 1000));
  await spoofedIdCheck.rejects.toThrow('Invalid maintenance audit event');
  const responseCheck = expect((await list(Reader.Admin, '?type=memory')).body);
  responseCheck.not.toContain(privateText);
  checkPrivateLogs();
}

it('rejects a spoofed nightly actor without logging its private references',
  spoofedActor);

/** Skip shared and legacy nights while keeping the later invitation visible. */
async function sharedNight()
{
  await maintenance('personal-intent', Night.Due);
  const personal = (await nats.store.readEvent(await nats.store.head())).event;
  for (const kind of [sharedConversation, 'assistant_notes'] as const) {
    const sharedScope = memoryScopeId('test', kind, `shared-${kind}`);
    const shared = { ...personal, id: `shared-${kind}`, subject: `scope-${sharedScope}`,
      data: { ...messageObjectSchema.parse(personal.data),
        scopeId: sharedScope, scopeKind: kind, memberId: AccessRole.Owner } };
    const parsed = parseEventByType(shared);
    assert.equal(parsed.success, true);
    const expectedSequence = await nats.store.head(shared.subject);
    assert.equal((await nats.store.append({ event: shared, expectedSequence })).status, WorkStatus.Appended);
  }
  const legacyData = messageObjectSchema.parse(personal.data);
  delete legacyData['scopeKind'];
  delete legacyData['publicReference'];
  const legacy = { ...personal, id: 'legacy-night', data: legacyData };
  const legacySequence = await nats.store.head(legacy.subject);
  assert.equal((await nats.store.append({ event: legacy, expectedSequence: legacySequence })).status,
    WorkStatus.Appended);
  await append('member-late', AuditEvent.Invited, {
    memberId: 'late', role: Reader.Member, invitationId: 'invite-late', invitedBy: AccessRole.Owner,
    email: 'late@example.test',
    invitedIdentity: { issuer: config.issuerUrl, sub: 'late' },
    expiresAt: '2030-01-01T00:00:00Z',
  }, 'invite-late');
  await runner.run(auditTrail);
  const response = await list(Reader.Admin, '?type=member');
  assert.equal(response.statusCode, 200);
  assert.ok(response.body.includes('invite-late'));
  assert.ok(!response.body.includes('shared-group'));
  assert.ok(!response.body.includes('shared-assistant_notes'));
  assert.ok(!response.body.includes('legacy-night'));
  await rebuildAuditProjection(db, nats.store,
    createLogger('shared-maintenance-replay', { level: 'silent' }), { verify: true });
  const rebuilt = await list(Reader.Admin, '?type=member');
  checkReplay(response, rebuilt);
}

it('skips valid shared memory receipts and continues with later audit history',
  sharedNight);

/** Discard a stored task link when its required scope is missing. */
async function staleScope()
{
  await maintenance('night-without-scope', Night.Prepared);
  const injectedLink = `/api/memory/${scopeId}/maintenance`;
  await db.query(`UPDATE audit_entries SET metadata =
    (metadata - 'maintenanceScopeId') || jsonb_build_object('taskHref', $1::text)
    WHERE silo = 'test' AND event_id = 'night-without-scope'`, [injectedLink]);
  const owner = await readPage(AccessRole.Owner, '?type=memory');
  const admin = await readPage(Reader.Admin, '?type=memory');
  assert.equal(owner.rows[0]?.records[0]?.taskHref, undefined);
  assert.equal(admin.rows[0]?.records[0]?.taskHref, undefined);
  assert.equal(admin.rows[0]?.records[0]?.maintenanceRootId, undefined);
  assert.equal(admin.rows[0]?.records[0]?.maintenanceMemberId, undefined);
}

it('removes a stale task link when the saved scope is missing',
  staleScope);

/** Combine each pending night and result without granting the reader new permissions. */
async function nightProgress()
{
  await maintenance('night-due', Night.Due);
  await maintenance('night-refused', Night.Refused);
  await maintenance('second-result', Night.Prepared);
  await maintenance('late-due', Night.Due);
  const owner = await readPage(AccessRole.Owner, '?type=memory');
  assert.equal(owner.rows.length, 1);
  assert.equal(owner.rows[0]?.id, nightReferenceByDate[firstNight]);
  assert.equal(owner.rows[0]?.records[0]?.maintenanceAction, Night.Refused);
  assert.equal(owner.rows[0]?.outcome, AuditOutcome.NotDispatched);
  const querySpy = vi.spyOn(db, 'query');
  const overviewReply = await app.inject({ url: '/api/org/overview', headers: headers(AccessRole.Owner) });
  assert.equal(overviewReply.statusCode, 200, overviewReply.body);
  let memoryQueryFound = false;
  for (const [sql] of querySpy.mock.calls) {
    if (typeof sql === 'string' &&
        sql.includes("event_type = 'memory.maintenance_recorded'")) {
      const sqlCheck = expect(sql);
      sqlCheck.toContain('LIMIT 51');
      memoryQueryFound = true;
    }
  }
  assert.equal(memoryQueryFound, true);
  const overview = overviewReplySchema.parse(overviewReply.json());
  const memoryTasks = overview.rows.filter(isMemoryTask);
  const memoryIds = memoryTasks.map(rowId);
  assert.deepEqual(memoryIds, [nightReferenceByDate[firstNight]]);
  const foreign = await list(guestId, '?type=memory');
  assert.equal(foreign.statusCode, 403);
  const link = owner.rows[0]?.records[0]?.taskHref;
  assert.ok(link);
  const inaccessible = await app.inject({ url: link, headers: headers(Reader.Admin) });
  assert.notEqual(inaccessible.statusCode, 200);
  assert.ok(!inaccessible.body.includes(privateText));
  await append('member-admin', AuditEvent.Removed, {
    memberId: Reader.Admin, removedBy: AccessRole.Owner, reason: accessRemoved,
  }, 'remove-admin-after-night');
  assert.equal((await list(Reader.Admin, '?type=memory')).statusCode, 403);
  assert.equal((await detail(Reader.Admin, 'night-refused')).statusCode, 403);
}

it('keeps one row for a pending night and its result, without granting a reader access',
  nightProgress);

/** Select only tasks created by personal Memory maintenance. */
function isMemoryTask(row: OverviewTask): boolean
{
  return row.source === memorySource;
}

/** Show both owners safe routine history and refuse access once membership ends. */
async function routinePrivacy()
{
  const dueDefinition = getEventDefinition('routine.due');
  const stopDefinition = getEventDefinition('routine.run_stop_requested');
  if (!dueDefinition || !stopDefinition)
    throw new Error('Routine examples unavailable');
  const due = messageObjectSchema.parse(dueDefinition.example);
  const stop = messageObjectSchema.parse(stopDefinition.example);
  const originalDefinition = messageObjectSchema.parse(due['definition']);
  for (const [routineId, routineOwnerId, occurrenceId] of [
    ['first', AccessRole.Owner, 'first-slot'], ['second', Reader.Admin, 'second-slot'],
  ]) {
    await append(`routine-${routineId}`, 'routine.due', {
      ...due, routineId, occurrenceId,
      definition: { ...originalDefinition, ownerId: routineOwnerId },
    }, `due-${routineId}`);
  }
  await append('routine-first', 'routine.run_stop_requested', {
    ...stop, routineId: 'first', occurrenceId: 'first-slot', actorId: AccessRole.Owner,
  }, 'stop-first');
  await runner.run(auditTrail);
  for (const memberId of [AccessRole.Owner, Reader.Admin, 'reviewer']) {
    const response = await list(memberId, '?family=routines');
    assert.equal(response.statusCode, 200, response.body);
    const page = auditResponseSchema.parse(response.json());
    assert.equal(page.rows.length, 2);
    assert.ok(page.rows.some(hasOwnerAction));
    assert.ok(!response.body.includes('ZmFrZS1jaXBoZXJ0ZXh0'));
    assert.ok(!response.body.includes('orders:read'));
    assert.ok(!response.body.includes(privateText));
    assert.ok(!response.body.includes('routineId'));
    assert.ok(!response.body.includes('routineOwnerId'));
  }
  assert.equal((await list(guestId, '?family=routines')).statusCode, 403);
  await append('member-admin', AuditEvent.Removed, {
    memberId: Reader.Admin, removedBy: AccessRole.Owner, reason: accessRemoved,
  }, 'remove-admin-after-routine');
  assert.equal((await list(Reader.Admin, '?family=routines')).statusCode, 403);
}

it('shows only safe routine metadata to two owners and an admin, then refuses removal',
  routinePrivacy);
