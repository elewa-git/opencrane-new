/** @file Check which dispatch records a reader can see when an attempt has no final outcome. */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { Writable } from 'node:stream';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { sessionCookie } from '@opencrane/auth/testing';
import { createStore, memberAuthorisation } from '@opencrane/authz';
import { databases, openfga } from '@opencrane/authz/testing';
import { natsFixture } from '@opencrane/event-store/testing';
import { savedEventFields } from '@opencrane/events-envelope/testing';
import type { EventEnvelope } from '@opencrane/events-envelope/types';
import { createLogger } from '@opencrane/observability';
import { auditDetailSchema, auditResponseSchema } from '@opencrane/protocol-record-history';
import type { AuditRecord } from '@opencrane/protocol-record-history/types';
import { auditTrail, connectMemberFeed, members, pgDb, ProjectionRunner,
  rebuildAuditProjection } from '@opencrane/projections';
import { buildServer } from '../../src/server.ts';
import { testAuthConfig } from '../support/test-auth-config.ts';
import { event } from './example.ts';

const config = { ...testAuthConfig(), expectedOrgId: 'org-acme' };
const canary = 'private-arguments-upstream-reply-credential-canary';
let nats: Awaited<ReturnType<typeof natsFixture>>;
let dbs: Awaited<ReturnType<typeof databases>>;
let fga: Awaited<ReturnType<typeof openfga>>;
let feed: Awaited<ReturnType<typeof connectMemberFeed>>;
let app: ReturnType<typeof buildServer>;
let runner: ProjectionRunner;
let logs: string;

async function append(saved: EventEnvelope)
{
  const expectedSequence = await nats.store.head(saved.subject);
  const result = await nats.store.append({ event: saved, expectedSequence });
  assert.equal(result.status, 'appended');
}

function headers(member = 'admin', orgId = 'org-acme')
{
  const now = Math.floor(Date.now() / 1000);
  const session = { sub: member, orgId, roles: [], authTime: now, exp: now + 600 };
  return { cookie: sessionCookie(config, session).cookie,
    authorization: `Bearer ${canary}` };
}

async function setup()
{
  nats = await natsFixture();
  dbs = await databases();
  fga = await openfga();
  const db = pgDb(dbs.queue);
  const auth = memberAuthorisation(await createStore(fga.apiUrl, 'test'));
  logs = '';
  function write(chunk: Buffer, _encoding: BufferEncoding, callback: () => void)
  {
    logs += chunk.toString();
    callback();
  }
  const sink = new Writable({ write });
  const logger = createLogger('dispatch-audit-test', { destination: sink, level: 'info' });
  runner = new ProjectionRunner(db, nats.store, logger);
  await runner.initialise(members);
  await runner.initialise(auditTrail);
  for (const role of ['admin', 'member'] as const) {
    const invited = event('member.invited', `member-${role}`, {
      memberId: role, role, invitationId: role,
      invitedIdentity: { issuer: config.issuerUrl, sub: role },
      expiresAt: '2030-01-01T00:00:00Z',
    });
    const joined = event('member.joined', `member-${role}`, {
      memberId: role, role, invitationId: role,
    });
    joined.principal = { kind: 'human', id: role };
    await append(invited);
    await append(joined);
    await auth.handler.handle(joined, db);
  }
  await runner.run(members);
  feed = await connectMemberFeed(String(dbs.queue.options.connectionString));
  const audit = { silo: 'test', store: nats.store, db, feed, binding: auth.binding };
  app = buildServer(config, { audit, logDestination: sink });
}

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

type Outcome = 'responded' | 'outcome_unknown' | 'not_dispatched';
function dispatchEvents(outcome?: Outcome)
{
  const requestId = randomUUID();
  const subject = `decision-${requestId}`;
  const approvalId = randomUUID();
  const decision = event('decision.recorded', subject, {
    requestId, permitId: requestId, route: 'mcp', outcome: 'allow', reason: 'policy_allow',
    requesterId: 'admin', conversationId: 'conversation', turnId: 'turn',
    serverId: 'server', toolName: 'write', callId: 'call', logicalRequestId: 'a'.repeat(64),
  });
  decision.correlation = { approval: approvalId };
  const binding = { connectionId: 'installed', generation: 1,
    recordDigest: 'b'.repeat(64), reviewRevision: 1 };
  const start = event('tool.dispatch_started', subject, {
    requestId, serverId: 'server', ...binding,
    ...(outcome === 'not_dispatched' ? {} : { adapter: 'remote_https' }),
  });
  start.id = `${requestId}:tool-dispatch-started`;
  let evidence = 'adapter_transport_uncertain';
  if (outcome === 'responded') {
    evidence = 'adapter_response_received';
  }
  if (outcome === 'not_dispatched') {
    evidence = 'dispatch_refused';
  }
  const adapter = { ...binding, decisionId: decision.id, startId: start.id };
  const observation = event('tool.dispatch_recorded', subject, {
    requestId, approvalId, conversationId: 'conversation', turnId: 'turn',
    serverId: 'server', toolName: canary, callId: canary, logicalRequestId: 'a'.repeat(64),
    startedAt: start.time, durationMs: 10, outcome: outcome ?? 'outcome_unknown', evidence,
    ...(outcome === 'not_dispatched' ? {} : { adapter }),
  });
  observation.id = `${requestId}:tool-dispatch`;
  return { requestId, decision, start, observation, approvalId };
}

function recordId(record: AuditRecord)
{
  return record.eventId;
}

async function list(requestId: string, outcome?: string)
{
  let url = `/api/org/history?requestId=${requestId}`;
  if (outcome !== undefined) {
    url += `&outcome=${outcome}`;
  }
  const reply = await app.inject({ url, headers: headers() });
  assert.equal(reply.statusCode, 200);
  assert.equal(reply.headers['cache-control'], 'no-store');
  const replyBodyCheck = expect(reply.body);
  replyBodyCheck.not.toContain(canary);
  return auditResponseSchema.parse(reply.json());
}

async function detail(id: string, before?: number)
{
  let url = `/api/org/history/${id}?limit=7`;
  if (before !== undefined) {
    url += `&before=${before}`;
  }
  const reply = await app.inject({ url, headers: headers() });
  assert.equal(reply.statusCode, 200);
  const replyBodyCheck = expect(reply.body);
  replyBodyCheck.not.toContain(canary);
  return auditDetailSchema.parse(reply.json());
}

async function savedOutcome(outcome: Outcome)
{
  const saved = dispatchEvents(outcome);
  await append(saved.decision);
  await append(saved.start);
  await append(saved.observation);
  await runner.run(auditTrail);
  const statuses = { responded: 'recorded', outcome_unknown: 'unknown',
    not_dispatched: 'not_dispatched' };
  const expectedStatus = statuses[outcome];
  const before = await list(saved.requestId);
  const originalRowsCheck = expect(before.rows);
  originalRowsCheck.toHaveLength(1);
  const row = before.rows[0]!;
  const dispatchIdsCheck = expect(row.records.map(recordId));
  dispatchIdsCheck.toEqual([
    saved.decision.id, saved.start.id, saved.observation.id,
  ]);
  const dispatchStartCheck = expect(row.records[1]);
  dispatchStartCheck.toMatchObject({ type: 'tool.dispatch_started', status: 'recorded' });
  const dispatchResultCheck = expect(row.records[2]);
  dispatchResultCheck.toMatchObject({
    type: 'tool.dispatch_recorded', status: expectedStatus, source: 'gateway',
  });
  assert.equal(row.outcome, expectedStatus);
  const filteredHistoryCheck = expect(await list(saved.requestId, expectedStatus));
  filteredHistoryCheck.toEqual(before);
  assert.equal(row.reservedCents, undefined);
  assert.equal(row.settledCents, undefined);
  const firstDetail = await detail(saved.decision.id);
  const detailIdsCheck = expect(firstDetail.records.map(recordId));
  detailIdsCheck.toEqual([
    saved.observation.id, saved.start.id, saved.decision.id,
  ]);
  assert.equal(firstDetail.records[0]?.source, 'gateway');
  // Deliver the saved observation again, then rebuild all rows from the real event store.
  const position = firstDetail.records[0].position;
  await auditTrail.apply(pgDb(dbs.queue), saved.observation, position);
  const head = await nats.store.head();
  const appends = vi.spyOn(nats.store, 'append');
  const logger = createLogger('audit-replay', { level: 'silent' });
  await rebuildAuditProjection(pgDb(dbs.queue), nats.store, logger, { verify: true });
  const historyCheck = expect(await list(saved.requestId));
  historyCheck.toEqual(before);
  const detailPageCheck = expect(await detail(saved.decision.id));
  detailPageCheck.toEqual(firstDetail);
  await dbs.queue.query("DELETE FROM audit_entries WHERE event_type LIKE 'tool.dispatch_%'");
  const rebuilt = await rebuildAuditProjection(pgDb(dbs.queue), nats.store, logger);
  assert.equal(rebuilt.changed, true);
  const repairedHistory = expect(await list(saved.requestId));
  repairedHistory.toEqual(before);
  const appendsCheck = expect(appends);
  appendsCheck.not.toHaveBeenCalled();
  assert.equal(await nats.store.head(), head);
  const rows = await dbs.queue.query('SELECT * FROM audit_entries');
  const encodedRowsCheck = expect(JSON.stringify(rows.rows));
  encodedRowsCheck.not.toContain(canary);
  const logsCheck = expect(logs);
  logsCheck.toContain('handler.completed');
  logsCheck.toContain(saved.observation.id);
  logsCheck.not.toContain(canary);
  assert.equal(await nats.store.head('budget-test'), 0);
}

const dispatchOutcomes = it.each(['responded', 'outcome_unknown', 'not_dispatched'] as const);
dispatchOutcomes(
  'reads saved %s dispatch evidence through authorised list and detail, including replay',
  savedOutcome);

async function boundedUnknown()
{
  const saved = dispatchEvents('outcome_unknown');
  await append(saved.decision);
  await runner.run(auditTrail);
  assert.equal((await list(saved.requestId)).rows[0]?.outcome, 'unknown');
  await append(saved.start);
  await runner.run(auditTrail);
  assert.equal((await list(saved.requestId)).rows[0]?.outcome, 'unknown');
  await append(saved.observation);
  const expected = [saved.decision.id, saved.start.id, saved.observation.id];
  for (let index = 0; index < 25; index++) {
    const generic = event('gateway.observation_recorded', `gateway-${index}`, {
      requestId: saved.requestId, outcome: 'error', reason: 'observation_missing',
    });
    generic.correlation = { permit: saved.requestId };
    await append(generic);
    expected.push(generic.id);
  }
  const genericEffect = event('effect.observed', 'effect-later', {
    permitId: saved.requestId, outcome: 'success', costCents: 0,
    tool: canary, destination: canary,
  });
  await append(genericEffect);
  expected.push(genericEffect.id);
  await runner.run(auditTrail);
  const page = await list(saved.requestId);
  const pageRowsCheck = expect(page.rows);
  pageRowsCheck.toHaveLength(1);
  assert.equal(page.rows[0]?.outcome, 'unknown');
  assert.equal(page.rows[0]?.hasMoreEvidence, true);
  const attemptRecordsCheck = expect(page.rows[0]?.records);
  attemptRecordsCheck.toHaveLength(21);
  const seen: string[] = [];
  let before: number | undefined;
  do {
    const page = await detail(saved.decision.id, before);
    seen.push(...page.records.map(recordId));
    before = page.nextBefore;
  } while (before !== undefined);
  expected.reverse();
  const receivedIdsCheck = expect(seen);
  receivedIdsCheck.toEqual(expected);
  await runner.rebuild(auditTrail);
  const historyCheck = expect(await list(saved.requestId));
  historyCheck.toEqual(page);
}

it('keeps missing and adapter-unknown dispatch uncertain with bounded, ordered evidence',
  boundedUnknown);

const missingOutcomeCases = [
  { order: 'start first', rebuild: false },
  { order: 'start last', rebuild: false },
  { order: 'start first', rebuild: true },
  { order: 'start last', rebuild: true },
];
async function missingOutcome(testCase: typeof missingOutcomeCases[number])
{
  const saved = dispatchEvents();
  const effectData = {
    permitId: saved.requestId, outcome: 'success', costCents: 0,
    tool: canary, destination: canary,
  };
  const genericEffect = event('effect.observed', 'effect-generic', effectData);
  const evidence = [saved.start, genericEffect];
  const expectedIds = [saved.start.id, genericEffect.id];
  if (testCase.order === 'start last') {
    evidence.reverse();
    expectedIds.reverse();
  }
  await append(saved.decision);
  // Process each arrival so the final event must refresh the saved outcome filter.
  for (const savedEvent of evidence) {
    await append(savedEvent);
    await runner.run(auditTrail);
  }
  const head = await nats.store.head();
  const appends = vi.spyOn(nats.store, 'append');
  if (testCase.rebuild) {
    const logger = createLogger('missing-dispatch-replay', { level: 'silent' });
    await rebuildAuditProjection(pgDb(dbs.queue), nats.store, logger);
  }
  const unknown = await list(saved.requestId, 'unknown');
  const uncertainRowsCheck = expect(unknown.rows);
  uncertainRowsCheck.toHaveLength(1);
  assert.equal(unknown.rows[0]?.outcome, 'unknown');
  const historyCheck = expect(await list(saved.requestId));
  historyCheck.toEqual(unknown);
  const success = await list(saved.requestId, 'success');
  const successRowsCheck = expect(success.rows);
  successRowsCheck.toEqual([]);
  expectedIds.unshift(saved.decision.id);
  const uncertainIdsCheck = expect(unknown.rows[0]?.records.map(recordId));
  uncertainIdsCheck.toEqual(expectedIds);
  expectedIds.reverse();
  const records = await detail(saved.decision.id);
  const detailIdsCheck = expect(records.records.map(recordId));
  detailIdsCheck.toEqual(expectedIds);
  const appendsCheck = expect(appends);
  appendsCheck.not.toHaveBeenCalled();
  assert.equal(await nats.store.head(), head);
}

const missingOutcomes = it.each(missingOutcomeCases);
missingOutcomes(
  'keeps a missing dispatch outcome unknown despite generic success: $order, rebuild=$rebuild',
  missingOutcome);

async function isolatesStarts(reference: 'permit' | 'approval')
{
  const saved = dispatchEvents('responded');
  const other = dispatchEvents();
  // Share only the dispatch observation's approval to test dispatch isolation.
  saved.decision.correlation = {};
  if (reference === 'permit') {
    other.start.correlation = { permit: saved.requestId };
  } else {
    other.start.correlation = { approval: saved.approvalId };
  }
  const events = [saved.decision, saved.start, saved.observation, other.decision, other.start];
  for (const savedEvent of events) {
    await append(savedEvent);
  }
  await runner.run(auditTrail);
  const expectedIds = [saved.decision.id, saved.start.id, saved.observation.id];
  const page = await list(saved.requestId);
  const pageRowsCheck = expect(page.rows);
  pageRowsCheck.toHaveLength(1);
  const attemptIdsCheck = expect(page.rows[0]?.records.map(recordId));
  attemptIdsCheck.toEqual(expectedIds);
  assert.equal(page.rows[0]?.outcome, 'recorded');
  expectedIds.reverse();
  const records = await detail(saved.decision.id);
  const detailIdsCheck = expect(records.records.map(recordId));
  detailIdsCheck.toEqual(expectedIds);
  const otherPage = await list(other.requestId);
  const otherAttemptsCheck = expect(otherPage.rows);
  otherAttemptsCheck.toHaveLength(1);
  assert.equal(otherPage.rows[0]?.outcome, 'unknown');
  const otherAttemptIdsCheck = expect(otherPage.rows[0]?.records.map(recordId));
  otherAttemptIdsCheck.toEqual([other.decision.id, other.start.id]);
}

const dispatchReferences = it.each(['permit', 'approval'] as const);
dispatchReferences(
  'keeps another attempt\'s dispatch start out of list and detail despite a shared %s',
  isolatesStarts);

async function preservesRefusedDecision(decision: 'ask' | 'deny')
{
  const saved = dispatchEvents('responded');
  const data = savedEventFields.parse(saved.decision.data);
  saved.decision.data = { ...data, outcome: decision };
  await append(saved.decision);
  await append(saved.start);
  await append(saved.observation);
  await runner.run(auditTrail);
  const page = await list(saved.requestId, 'not_dispatched');
  const pageRowsCheck = expect(page.rows);
  pageRowsCheck.toHaveLength(1);
  assert.equal(page.rows[0]?.decision, decision);
  assert.equal(page.rows[0]?.outcome, 'not_dispatched');
  const attemptIdsCheck = expect(page.rows[0]?.records.map(recordId));
  attemptIdsCheck.toEqual([
    saved.decision.id, saved.start.id, saved.observation.id,
  ]);
  const historyCheck = expect(await list(saved.requestId));
  historyCheck.toEqual(page);
}

const refusedDecisions = it.each(['ask', 'deny'] as const);
refusedDecisions(
  'keeps an %s decision not dispatched even when a related dispatch has responded',
  preservesRefusedDecision);

async function isolatesAttempts()
{
  const saved = dispatchEvents('responded');
  const other = dispatchEvents('outcome_unknown');
  await append(saved.decision);
  await append(saved.start);
  await append(saved.observation);
  // Reuse an approval but keep the second attempt's own request authoritative.
  const otherData = savedEventFields.parse(other.observation.data);
  other.observation.data = { ...otherData, approvalId: saved.approvalId };
  other.observation.correlation = { request: saved.requestId, permit: saved.requestId };
  await append(other.observation);
  const approval = event('approval.decided', `approval-${saved.approvalId}`, {
    approvalId: saved.approvalId, reason: canary,
  });
  await append(approval);
  const foreign = { ...saved.observation, id: randomUUID(), silo: 'other' };
  await append(foreign);
  await runner.run(auditTrail);
  const records = (await detail(saved.decision.id)).records;
  const recordIdsCheck = expect(records.map(recordId));
  recordIdsCheck.toEqual([
    approval.id, saved.observation.id, saved.start.id, saved.decision.id,
  ]);
  const historyCheck = expect((await list(saved.requestId)).rows);
  historyCheck.toHaveLength(1);
  for (const path of ['', `/${saved.decision.id}`]) {
    const foreignReply = await app.inject({ url: `/api/org/history${path}`,
      headers: headers('admin', 'other-org') });
    assert.equal(foreignReply.statusCode, 403);
    const foreignReplyBodyCheck = expect(foreignReply.body);
    foreignReplyBodyCheck.not.toContain(saved.decision.id);
  }
  for (const member of ['member', 'admin']) {
    if (member === 'admin') {
      const roleChangeData = {
        memberId: 'admin', previousRole: 'admin', newRole: 'member', changedBy: 'owner',
      };
      const roleChange = event('member.role_changed', 'member-admin', roleChangeData);
      await append(roleChange);
    }
    for (const path of ['', `/${saved.decision.id}`]) {
      const reply = await app.inject({ url: `/api/org/history${path}`, headers: headers(member) });
      assert.equal(reply.statusCode, 403);
      const replyBodyCheck = expect(reply.body);
      replyBodyCheck.not.toContain(saved.decision.id);
    }
  }
  const removalData = { memberId: 'admin' };
  const removal = event('member.removed', 'member-admin', removalData);
  await append(removal);
  for (const path of ['', `/${saved.decision.id}`]) {
    const reply = await app.inject({ url: `/api/org/history${path}`, headers: headers() });
    assert.equal(reply.statusCode, 403);
    const replyBodyCheck = expect(reply.body);
    replyBodyCheck.not.toContain(saved.decision.id);
  }
}

it('isolates dispatch attempts and silos and refuses ordinary, demoted and removed readers',
  isolatesAttempts);
