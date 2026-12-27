/** @file Verify access and settlement details when an operator resolves an uncertain charge. */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { Writable } from 'node:stream';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { sessionCookie, testAuthConfig } from '@opencrane/auth/testing/fixtures';
import { createStore } from '@opencrane/authz/client';
import { memberAuthorisation } from '@opencrane/authz/members';
import { databases, openfga } from '@opencrane/authz/testing';
import { natsFixture } from '@opencrane/event-store/testing';
import type { EventPayload } from '@opencrane/events-definitions/types';
import { savedEventFields } from '@opencrane/events-envelope/testing';
import type { EventEnvelope } from '@opencrane/events-envelope/types';
import { budgets } from '@opencrane/budgets-accounting';
import {
  initialiseBudgetProjection,
  rebuildBudgetProjection,
} from '@opencrane/budgets-accounting/rebuild';
import { BudgetActor } from '@opencrane/models/budget-actor';
import { resolveEffect } from '@opencrane/models/reconciliation';
import { priceTableId } from '@opencrane/models-pricing';
import { history } from '@opencrane/event-store/event-history';
import { createLogger } from '@opencrane/observability';
import { auditDetailSchema, auditResponseSchema } from '@opencrane/protocol-record-history';
import type { AuditRecord } from '@opencrane/protocol-record-history/types';
import { auditTrail } from '@opencrane/projections/audit';
import { connectMemberFeed, pgDb } from '@opencrane/projections/postgres';
import { members } from '@opencrane/projections/members';
import { ProjectionRunner } from '@opencrane/projections/runner';
import { rebuildAuditProjection } from '@opencrane/projections/audit-rebuild';
import { buildServer } from '../../src/server.ts';
import {
  appendSucceeded, AuditEvent, AuditOutcome, canary, Decision, Principal, Reader,
} from './choices.ts';
import { event } from './example.ts';

/** An operator's saved decision is independent of the current accounting projection. */
const Settlement = { Settled: 'settled', Released: 'released' } as const;
const resolutionOutcomes = Object.values(Settlement);
type ResolutionOutcome = typeof resolutionOutcomes[number];

const Evidence = { Receipt: 'provider_receipt', Dispatch: 'dispatch_record' } as const;
const ChargeEvent = {
  Resolved: 'effect.resolved',
  Reserved: 'budget.reserved',
  Settled: 'budget.settled',
} as const;
const Access = {
  Demotion: 'demotion',
  Removal: 'removal',
  Slow: 'slow',
  Unchanged: 'unchanged',
} as const;
const Accounting = {
  Current: 'current',
  Applying: 'applying',
  Unavailable: 'unavailable',
  Absent: 'absent',
} as const;
const Balance = {
  Held: 'held',
  Settled: 'settled',
  NotDispatched: 'not_dispatched',
} as const;
const permit = 'permit';
const accessRemoved = 'access_removed';
const modelAllowed = 'model_allowed';
const personActor = 'person';
const assistantSession = 'agent_session';
const personalAssistant = 'personal';
const listPath = '';

const config = { ...testAuthConfig(), expectedOrgId: 'org-acme' };
let nats: Awaited<ReturnType<typeof natsFixture>>;
let dbs: Awaited<ReturnType<typeof databases>>;
let fga: Awaited<ReturnType<typeof openfga>>;
let feed: Awaited<ReturnType<typeof connectMemberFeed>>;
let app: ReturnType<typeof buildServer>;
let runner: ProjectionRunner;
let logs: string;
let auth: ReturnType<typeof memberAuthorisation>;
let db: ReturnType<typeof pgDb>;

/** Forward each projection's own row and parameter types while pausing its read. */
type ProjectionRow = Awaited<ReturnType<typeof db.query>>['rows'][number];
type QueryArguments = Parameters<typeof db.query>;
type QueryValues = QueryArguments[1];
type PausedRead<Values extends QueryValues> = [
  sql: QueryArguments[0],
  values?: Values,
  options?: QueryArguments[2],
];

async function append(saved: EventEnvelope)
{
  const expectedSequence = await nats.store.head(saved.subject);
  const result = await nats.store.append({ event: saved, expectedSequence });
  assert.equal(result.status, appendSucceeded);
}

function headers(member: string = Reader.Admin, orgId = config.expectedOrgId)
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
  db = pgDb(dbs.queue);
  auth = memberAuthorisation(await createStore(fga.apiUrl, 'test'));
  logs = '';
  function write(chunk: Buffer, _encoding: BufferEncoding, callback: () => void)
  {
    logs += chunk.toString();
    callback();
  }
  const sink = new Writable({ write });
  const logger = createLogger('resolution-audit-test', { destination: sink, level: 'info' });
  runner = new ProjectionRunner(db, nats.store, logger);
  await runner.initialise(members);
  await runner.initialise(auditTrail);
  for (const role of [Reader.Admin, Reader.Member] as const) {
    const invited = event(AuditEvent.Invited, `member-${role}`, {
      memberId: role, role, invitationId: role,
      invitedIdentity: { issuer: config.issuerUrl, sub: role },
      expiresAt: '2030-01-01T00:00:00Z',
    });
    const joined = event(AuditEvent.Joined, `member-${role}`, {
      memberId: role, role, invitationId: role,
    });
    joined.principal = { kind: Principal.Human, id: role };
    await append(invited);
    await append(joined);
    await auth.handler.handle(joined, db);
  }
  await runner.run(members);
  feed = await connectMemberFeed(String(dbs.queue.options.connectionString));
  const audit = { silo: 'test', store: nats.store, db, feed, binding: auth.binding };
  vi.stubEnv('LOG_LEVEL', 'info');
  app = buildServer(config, { audit, logDestination: sink });
  vi.unstubAllEnvs();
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

function resolution(
  permitId: string = permit,
  outcome: ResolutionOutcome = Settlement.Settled,
  settledCents = 600,
)
{
  let evidence: EventPayload[] = [{ kind: Evidence.Receipt, reference: canary,
    digest: 'a'.repeat(64), amountCents: settledCents }];
  if (outcome === Settlement.Released) {
    evidence = [{ kind: Evidence.Dispatch, reference: canary,
      digest: 'a'.repeat(64), notDispatched: true }];
  }
  const saved = event(ChargeEvent.Resolved, `effect-${permitId}`, {
    permitId, reservationId: permitId, resolvedBy: Reader.Admin, outcome, settledCents, evidence,
  });
  saved.source = 'opencrane-server';
  saved.principal = { kind: Principal.Human, id: Reader.Admin };
  saved.commandId = `${canary}-command`;
  return saved;
}

function decision(permitId: string = permit)
{
  return event(AuditEvent.DecisionRecorded, `decision-${permitId}`, {
    permitId, requestId: permitId, conversationId: 'protected', requesterId: Reader.Admin,
    outcome: Decision.Allow, reason: modelAllowed,
  });
}

async function get(url: string)
{
  const response = await app.inject({ url, headers: headers() });
  assert.equal(response.statusCode, 200);
  assert.equal(response.headers['cache-control'], 'no-store');
  const responseBodyCheck = expect(response.body);
  responseBodyCheck.not.toContain(canary);
  responseBodyCheck.not.toContain('usage');
  responseBodyCheck.not.toContain('evidence');
  return response;
}

async function readHistory(url: string)
{
  const response = await get(url);
  return auditResponseSchema.parse(response.json());
}

async function readDetail(url: string)
{
  const response = await get(url);
  return auditDetailSchema.parse(response.json());
}

function isResolution(record: AuditRecord)
{
  return record.type === ChargeEvent.Resolved;
}

async function savedRecord(anchorId: string)
{
  const detail = await readDetail(`/api/org/history/${anchorId}`);
  const matches = detail.records.filter(isResolution);
  const matchesCheck = expect(matches);
  matchesCheck.toHaveLength(1);
  const saved = { ...matches[0]! };
  delete saved.currentAccounting;
  return saved;
}

async function checkSavedRecord(anchorId: string, original: AuditRecord)
{
  const saved = expect(await savedRecord(anchorId));
  saved.toEqual(original);
}

async function omitsPendingCharge()
{
  await append(decision());
  const settlement = { permitId: permit, reservationId: permit, settledCents: 0 };
  await append(event(ChargeEvent.Settled, 'budget-test', { ...settlement, outcome: AuditOutcome.Unknown }));
  await runner.run(auditTrail);
  const url = '/api/org/history?requestId=permit';
  const pending = await readHistory(url);
  const pendingChargeCheck = expect(pending.rows[0]);
  pendingChargeCheck.toMatchObject({ outcome: AuditOutcome.Unknown });
  assert.equal(pending.rows[0]?.settledCents, undefined);
  await append(event(ChargeEvent.Settled, 'budget-test', settlement));
  await runner.run(auditTrail);
  const confirmed = await readHistory(url);
  assert.equal(confirmed.rows[0]?.settledCents, 0);
}

it('distinguishes a missing charge from a confirmed zero in history', omitsPendingCharge);

async function racingOperators()
{
  const budget = new BudgetActor(nats.store, 'test');
  await budget.start(20000, 20000, 'group');
  const call = { model: 'gpt-6-astra', priceTableId, computerId: canary,
    assistantId: canary, requesterId: Reader.Admin, conversationId: 'protected',
    turnId: canary, threadId: canary, payingGroupId: 'group', contextDigest: '0'.repeat(64) };
  const permitId = await budget.beginCall(call);
  await budget.effect(permitId);
  const anchor = decision(permitId);
  await append(anchor);
  const joined = event(AuditEvent.Joined, 'member-operator', { memberId: 'operator', role: Reader.Admin });
  await append(joined);
  const expectedSequence = await nats.store.head(`effect-${permitId}`);
  const first = { commandId: 'first-resolution', expectedSequence, outcome: Settlement.Settled,
    settledCents: 600, evidence: [{ kind: Evidence.Receipt, reference: canary,
      digest: 'a'.repeat(64), amountCents: 600 }] };
  const second = { ...first, commandId: 'second-resolution' };
  const attempts = [resolveEffect(nats.store, 'test', permitId, Reader.Admin, first),
    resolveEffect(nats.store, 'test', permitId, 'operator', second)];
  const results = await Promise.all(attempts);
  function appended(result: typeof results[number])
  {
    return result.status === appendSucceeded;
  }
  const acceptedCheck = expect(results.filter(appended));
  acceptedCheck.toHaveLength(1);
  const rows = await history(nats.store, `effect-${permitId}`, 'test');
  function resolved(row: typeof rows[number])
  {
    return row.event.type === ChargeEvent.Resolved;
  }
  const resolutions = rows.filter(resolved);
  const resolutionsCheck = expect(resolutions);
  resolutionsCheck.toHaveLength(1);
  const saved = resolutions[0]!;
  await runner.run(auditTrail);
  const original = await savedRecord(anchor.id);
  const digest = createHash('sha256');
  digest.update(saved.event.commandId!);
  const originalCheck = expect(original);
  originalCheck.toEqual({ eventId: saved.event.id, type: ChargeEvent.Resolved,
    position: saved.sequence, recordedAt: saved.event.time, commandRef: digest.digest('hex'),
    actor: { kind: personActor, id: saved.event.principal!.id }, source: 'authoritative',
    status: AuditOutcome.Recorded, savedOutcome: Settlement.Settled, amountCents: 600 });
  const beforeObservation = await readHistory(
    `/api/org/history?requestId=${permitId}`);
  const unconfirmedCheck = expect(beforeObservation.rows[0]);
  unconfirmedCheck.toMatchObject({ outcome: AuditOutcome.Unknown, reservedCents: 0 });
  assert.equal(beforeObservation.rows[0]?.settledCents, undefined);
  const observation = event(AuditEvent.Observed, `effect-${permitId}`, {
    permitId, outcome: AuditOutcome.Success, costCents: 600, tool: canary, destination: canary,
  });
  await append(observation);
  await append(event('budget.ceiling_set', 'budget-test', { setBy: 'operator' }));
  await runner.run(auditTrail);
  await auditTrail.apply(db, saved.event, saved.sequence);
  await checkSavedRecord(anchor.id, original);
  const settlement = event(ChargeEvent.Settled, 'budget-test', { permitId,
    reservationId: permitId, settledCents: 600 });
  await append(settlement);
  await runner.run(auditTrail);
  await checkSavedRecord(anchor.id, original);
  const before = await get(`/api/org/history?requestId=${permitId}`);
  const settled = auditResponseSchema.parse(before.json());
  assert.equal(settled.rows[0]?.settledCents, 600);
  const state = structuredClone(budget.state);
  const head = await nats.store.head();
  const appends = vi.spyOn(nats.store, 'append');
  const logger = createLogger('resolution-replay', { level: 'silent' });
  await rebuildAuditProjection(db, nats.store, logger, { verify: true });
  await checkSavedRecord(anchor.id, original);
  assert.equal((await get(`/api/org/history?requestId=${permitId}`)).body, before.body);
  await db.query(
    "UPDATE audit_entries SET metadata = metadata - 'savedOutcome' WHERE event_id = $1",
    [saved.event.id]);
  const rebuilt = await rebuildAuditProjection(db, nats.store, logger);
  assert.equal(rebuilt.changed, true);
  await checkSavedRecord(anchor.id, original);
  const budgetStateCheck = expect(budget.state);
  budgetStateCheck.toEqual(state);
  const appendsCheck = expect(appends);
  appendsCheck.not.toHaveBeenCalled();
  assert.equal(await nats.store.head(), head);
  const logsCheck = expect(logs);
  logsCheck.toContain(saved.event.id);
  logsCheck.not.toContain(canary);
}

it('retains the one racing resolver through later equal observations, edits and replay', racingOperators);

async function zeroResolution(outcome: ResolutionOutcome)
{
  const anchor = decision();
  await append(anchor);
  const saved = resolution(permit, outcome, 0);
  await append(saved);
  await runner.run(auditTrail);
  const savedResolutionCheck = expect(await savedRecord(anchor.id));
  savedResolutionCheck.toMatchObject({ savedOutcome: outcome, amountCents: 0 });
  const list = await readHistory('/api/org/history?requestId=permit');
  assert.equal(list.rows[0]?.outcome, AuditOutcome.Unknown);
  assert.equal(list.rows[0]?.settledCents, undefined);
}

const zeroResolutions = it.each(resolutionOutcomes);
zeroResolutions('records %s zero without claiming budget settlement',
  zeroResolution);

/** Change one field at a time and ensure that no invalid record appears in history. */
const InvalidResolution = {
  Resolver: 'resolver',
  Source: 'source',
  Subject: 'subject',
  Permit: 'permit',
  Reservation: 'reservation',
  System: 'system',
  Agent: 'agent',
  NoPrincipal: 'absent-principal',
  Payload: 'payload',
  Fraction: 'fraction',
  Negative: 'negative',
  Overflow: 'overflow',
  ReleasedCost: 'released-cost',
  Evidence: 'evidence',
  ResolverId: 'resolver-id',
  PermitId: 'permit-id',
} as const;
const invalidCases = Object.values(InvalidResolution);

async function invalidResolution(invalid: typeof invalidCases[number])
{
  const saved = resolution();
  const data = savedEventFields.parse(saved.data);
  switch (invalid) {
    case InvalidResolution.Resolver:
      data['resolvedBy'] = 'operator';
      break;
    case InvalidResolution.ResolverId:
      data['resolvedBy'] = 'invalid:resolver';
      saved.principal = { kind: Principal.Human, id: 'invalid:resolver' };
      break;
    case InvalidResolution.PermitId:
      data['permitId'] = 'invalid:permit';
      data['reservationId'] = 'invalid:permit';
      saved.subject = 'effect-invalid:permit';
      break;
    case InvalidResolution.Source:
      saved.source = 'gateway';
      break;
    case InvalidResolution.Subject:
      saved.subject = 'effect-other';
      break;
    case InvalidResolution.Permit:
      data['permitId'] = 'other';
      break;
    case InvalidResolution.Reservation:
      data['reservationId'] = 'other';
      break;
    case InvalidResolution.System:
      saved.principal = { kind: Principal.System, id: Reader.Admin };
      break;
    case InvalidResolution.Agent:
      saved.principal = { kind: Principal.Agent, id: Reader.Admin };
      break;
    case InvalidResolution.NoPrincipal:
      delete saved.principal;
      break;
    case InvalidResolution.Payload:
      data['credential'] = canary;
      break;
    case InvalidResolution.Fraction:
      data['settledCents'] = 0.5;
      break;
    case InvalidResolution.Negative:
      data['settledCents'] = -1;
      break;
    case InvalidResolution.Overflow:
      data['settledCents'] = Number.MAX_SAFE_INTEGER + 1;
      break;
    case InvalidResolution.ReleasedCost:
      data['outcome'] = Settlement.Released;
      break;
    case InvalidResolution.Evidence:
      data['evidence'] = [{ reference: canary }];
      break;
  }
  saved.data = data;
  const invalidReplayCheck = expect(auditTrail.apply(db, saved, 100));
  await invalidReplayCheck.rejects.toThrow('Invalid resolution audit event');
  const stored = await db.query('SELECT event_id FROM audit_entries WHERE event_id = $1', [saved.id]);
  const storedRowsCheck = expect(stored.rows);
  storedRowsCheck.toEqual([]);
  const logsCheck = expect(logs);
  logsCheck.not.toContain(canary);
}

const invalidResolutions = it.each(invalidCases);
invalidResolutions('refuses untrusted resolution metadata without exposing payload: %s',
  invalidResolution);

async function conversationHistory(memberId: string)
{
  const response = await app.inject({ url: '/api/conversations/protected/history',
    headers: headers(memberId) });
  assert.equal(response.statusCode, 200);
  assert.equal(response.headers['cache-control'], 'no-store');
  const responseBodyCheck = expect(response.body);
  responseBodyCheck.not.toContain(canary);
  return auditResponseSchema.parse(response.json());
}

const historyRoles = [Reader.Member, Reader.Admin] as const;

async function participantResolution(memberId: typeof historyRoles[number])
{
  const assistant = event('assistant.created', 'assistant-personal', {
    assistantId: 'personal', ownerId: memberId, kind: personalAssistant,
  });
  const conversation = event('conversation.created', 'conversation-protected', {
    conversationId: 'protected', assistantId: 'personal', createdBy: memberId,
    mode: assistantSession,
  });
  for (const saved of [assistant, conversation]) {
    await append(saved);
    await auth.handler.handle(saved, db);
  }
  const anchor = event(AuditEvent.DecisionRecorded, 'decision-permit', {
    permitId: permit, requestId: permit, conversationId: 'protected',
    requesterId: memberId, outcome: Decision.Allow, reason: modelAllowed,
  });
  await append(anchor);
  const reserved = event(ChargeEvent.Reserved, 'budget-test', {
    permitId: permit, reservationId: permit, amountCents: 1000,
  });
  await append(reserved);
  const observed = event(AuditEvent.Observed, 'effect-permit', {
    permitId: permit, outcome: AuditOutcome.Success, costCents: 600,
  });
  await append(observed);
  const settled = event(ChargeEvent.Settled, 'budget-test', {
    permitId: permit, reservationId: permit, settledCents: 600,
  });
  await append(settled);
  await runner.run(auditTrail);
  const before = await conversationHistory(memberId);
  const originalRowsCheck = expect(before.rows);
  originalRowsCheck.toHaveLength(1);
  const firstRowCheck = expect(before.rows[0]);
  firstRowCheck.toMatchObject({ decision: Decision.Allow, outcome: AuditOutcome.Success });

  const saved = resolution();
  await append(saved);
  await runner.run(auditTrail);
  const savedResolutionCheck = expect(await savedRecord(anchor.id));
  savedResolutionCheck.toMatchObject({ savedOutcome: Settlement.Settled,
    amountCents: 600, actor: { kind: personActor, id: Reader.Admin } });
  const organisation = await readHistory(
    '/api/org/history?requestId=permit');
  const organisationHistoryCheck = expect(organisation.rows[0]);
  organisationHistoryCheck.toMatchObject({ reservedCents: 0, settledCents: 600 });
  const organisationRecordsCheck = expect(organisation.rows[0]?.records);
  organisationRecordsCheck.toContainEqual(expect.objectContaining({
    type: ChargeEvent.Reserved, amountCents: 1000,
  }));
  const listedResolutionCheck = expect(organisation.rows[0]?.records.find(isResolution));
  listedResolutionCheck.toMatchObject({
    savedOutcome: Settlement.Settled, amountCents: 600, actor: { kind: personActor, id: Reader.Admin },
  });
  if (memberId === Reader.Admin) {
    const demoted = event(AuditEvent.RoleChanged, 'member-admin', {
      memberId: Reader.Admin, previousRole: Reader.Admin, newRole: Reader.Member, changedBy: 'owner',
    });
    await append(demoted);
    await auth.handler.handle(demoted, db);
    await runner.run(members);
    await runner.run(auditTrail);
  }
  const eventPosition = await nats.store.head();
  const appends = vi.spyOn(nats.store, 'append');
  for (const replay of [false, true]) {
    if (replay) {
      const logger = createLogger('participant-resolution-replay', { level: 'silent' });
      await rebuildAuditProjection(db, nats.store, logger, { verify: true });
    }
    const result = await conversationHistory(memberId);
    const resolutionsCheck = expect.soft(result.rows[0]?.records.filter(isResolution));
    resolutionsCheck.toEqual([]);
    const resultCheck = expect.soft(result);
    resultCheck.toEqual(before);
    const reservedCheck = expect.soft(result.rows[0]?.reservedCents);
    reservedCheck.toBeUndefined();
    const settledCheck = expect.soft(result.rows[0]?.settledCents);
    settledCheck.toBeUndefined();
    for (const record of result.rows[0]!.records) {
      const recordAmountCentsCheck = expect.soft(record.amountCents);
      recordAmountCentsCheck.toBeUndefined();
      const recordSavedOutcomeCheck = expect.soft(record.savedOutcome);
      recordSavedOutcomeCheck.toBeUndefined();
      const currentBalanceCheck = expect.soft(record.currentAccounting);
      currentBalanceCheck.toBeUndefined();
    }
    const refused = await app.inject({ url: '/api/org/history', headers: headers(memberId) });
    assert.equal(refused.statusCode, 403);
  }
  const appendsCheck = expect(appends);
  appendsCheck.not.toHaveBeenCalled();
  assert.equal(await nats.store.head(), eventPosition);
}

const historyReaders = it.each(historyRoles);
historyReaders(
  'keeps resolution details out of the %s requester history before and after replay',
  participantResolution);

async function boundedHistory()
{
  const anchor = decision();
  await append(anchor);
  await append(resolution());
  for (let index = 0; index < 52; index++) {
    await append(decision(`other-${index}`));
    await append(event(AuditEvent.Observed, 'effect-permit', { permitId: permit,
      outcome: AuditOutcome.Success, costCents: 600, tool: canary, destination: canary }));
  }
  await runner.run(auditTrail);
  const first = await readHistory('/api/org/history?type=decision&limit=50');
  const firstPageCheck = expect(first.rows);
  firstPageCheck.toHaveLength(50);
  const next = await readHistory(
    `/api/org/history?type=decision&limit=50&before=${first.nextBefore}`);
  const nextPageCheck = expect(next.rows);
  nextPageCheck.toHaveLength(3);
  const ids = new Set<string>();
  for (const row of [...first.rows, ...next.rows]) ids.add(row.id);
  assert.equal(ids.size, 53);
  const list = await readHistory('/api/org/history?requestId=permit');
  const listedRecordsCheck = expect(list.rows[0]?.records);
  listedRecordsCheck.toHaveLength(21);
  assert.equal(list.rows[0]?.hasMoreEvidence, true);
  const page = await readDetail(`/api/org/history/${anchor.id}?limit=50`);
  const pageRecordsCheck = expect(page.records);
  pageRecordsCheck.toHaveLength(50);
  const older = await readDetail(
    `/api/org/history/${anchor.id}?limit=50&before=${page.nextBefore}`);
  const olderRecordsCheck = expect(older.records);
  olderRecordsCheck.toHaveLength(4);
  const records = [...page.records, ...older.records];
  const resolutionCountCheck = expect(records.filter(isResolution));
  resolutionCountCheck.toHaveLength(1);
  const resolutionCheck = expect(records.find(isResolution));
  resolutionCheck.toMatchObject({ savedOutcome: Settlement.Settled });
  ids.clear();
  for (const record of records) ids.add(record.eventId);
  assert.equal(ids.size, 54);
  const privateReply = await app.inject({ url: '/api/conversations/protected/history',
    headers: headers() });
  assert.equal(privateReply.statusCode, 403);
}

it('bounds list and detail above fifty records and refuses private conversation history', boundedHistory);

const historyChanges = [Access.Demotion, Access.Removal, Access.Slow] as const;

async function accessAfterLoading(change: typeof historyChanges[number])
{
  const anchor = decision();
  await append(anchor);
  await append(resolution());
  const foreign = { ...decision('foreign'), silo: 'foreign' };
  await append(foreign);
  await runner.run(auditTrail);
  const query = db.query.bind(db);
  const reads = vi.spyOn(nats.store, 'readStream');
  const heads = vi.spyOn(nats.store, 'head');
  let changed = false;
  let fail = false;
  async function load<Row extends ProjectionRow, Values extends QueryValues>(
    ...args: PausedRead<Values>
  )
  {
    if (!changed) {
      changed = true;
      if (change === Access.Slow) {
        const message = event('message.posted', 'conversation-unrelated', {
          conversationId: 'unrelated', utterance: 'Saved conversation prose',
        });
        await append(message);
        await delay(2100);
      } else {
        const type = change === Access.Demotion ? AuditEvent.RoleChanged : AuditEvent.Removed;
        let data: EventPayload = { memberId: Reader.Admin, previousRole: Reader.Admin,
          newRole: Reader.Member, changedBy: 'owner' };
        if (change === Access.Removal) {
          data = { memberId: Reader.Admin, removedBy: 'owner', reason: accessRemoved };
        }
        const saved = event(type, 'member-admin', data);
        await append(saved);
      }
      reads.mockClear();
      heads.mockClear();
    }
    if (fail)
      throw new Error(canary);
    return query<Row>(...args);
  }
  const databaseQuery = vi.spyOn(db, 'query');
  databaseQuery.mockImplementation(load);
  const paths = [listPath, `/${anchor.id}`, '/missing', `/${foreign.id}`];
  for (const failed of [false, true]) {
    fail = failed;
    for (const path of paths) {
      reads.mockClear();
      const response = await app.inject({ url: `/api/org/history${path}`, headers: headers() });
      if (change !== Access.Slow) {
        assert.equal(response.statusCode, 403);
        assert.equal(response.body, '{"status":"refused"}');
      } else if (failed) {
        assert.equal(response.statusCode, 503);
        assert.equal(response.body, '{"status":"unavailable"}');
      } else {
        assert.equal(response.statusCode, path === listPath || path === `/${anchor.id}` ? 200 : 404);
      }
      const responseBodyCheck = expect(response.body);
      responseBodyCheck.not.toContain(canary);
      function subject(call: Parameters<typeof nats.store.readStream>)
      {
        return call[0];
      }
      const subjectsReadCheck = expect(reads.mock.calls.map(subject));
      subjectsReadCheck.toEqual(['member-admin', 'ownership-test']);
      const headsCheck = expect(heads);
      headsCheck.not.toHaveBeenCalled();
    }
  }
  if (change === Access.Slow) {
    const logsCheck = expect(logs);
    logsCheck.toContain('Audit history unavailable');
    logsCheck.toContain('Audit detail unavailable');
  }
  const logsCheck = expect(logs);
  logsCheck.not.toContain(canary);
}

const accessChanges = it.each(historyChanges);
accessChanges(
  'checks access once after successful or failed history loads: %s', accessAfterLoading);

async function accountingRecord(anchorId: string)
{
  const detail = await readDetail(`/api/org/history/${anchorId}`);
  return detail.records.find(isResolution)!;
}

async function accountingFixture(outcome: ResolutionOutcome = Settlement.Settled, cents = 600)
{
  const budget = new BudgetActor(nats.store, 'test');
  await budget.start(20000, 20000, 'group');
  const call = { model: 'gpt-6-astra', priceTableId, computerId: canary,
    assistantId: canary, requesterId: Reader.Admin, conversationId: 'protected',
    turnId: canary, threadId: canary, payingGroupId: 'group', contextDigest: '0'.repeat(64) };
  const permitId = await budget.beginCall(call);
  const anchor = decision(permitId);
  await append(anchor);
  const saved = resolution(permitId, outcome, cents);
  await append(saved);
  await runner.run(auditTrail);
  const logger = createLogger('accounting-audit-test', { level: 'silent' });
  await initialiseBudgetProjection(db, nats.store, logger);
  return { budget, permitId, anchor, saved, logger };
}

async function pendingAccounting(outcome: ResolutionOutcome, cents: number, stateName: string)
{
  const { budget, permitId, anchor, saved, logger } = await accountingFixture(outcome, cents);
  const original = await savedRecord(anchor.id);
  const pending = await accountingRecord(anchor.id);
  const heldBalanceCheck = expect(pending.currentAccounting);
  heldBalanceCheck.toMatchObject({ status: Accounting.Current, state: Balance.Held,
    heldCents: 0, settledCents: null });
  const position = await nats.store.head();
  heldBalanceCheck.toMatchObject({ sequence: position, generation: 0 });
  await budget.settleRecorded(permitId, saved.id);
  await runner.run(budgets);
  const accountingCheck = expect((await accountingRecord(anchor.id)).currentAccounting);
  accountingCheck.toMatchObject({
    status: Accounting.Current, state: stateName, heldCents: 0, settledCents: cents });
  await checkSavedRecord(anchor.id, original);
  const state = structuredClone(budget.state);
  const head = await nats.store.head();
  const appends = vi.spyOn(nats.store, 'append');
  await rebuildBudgetProjection(db, nats.store, logger, { verify: true });
  const replayedBalance = expect((await accountingRecord(anchor.id)).currentAccounting);
  replayedBalance.toMatchObject({
    status: Accounting.Current, state: stateName, heldCents: 0, settledCents: cents });
  await checkSavedRecord(anchor.id, original);
  const budgetStateCheck = expect(budget.state);
  budgetStateCheck.toEqual(state);
  const appendsCheck = expect(appends);
  appendsCheck.not.toHaveBeenCalled();
  assert.equal(await nats.store.head(), head);
}

const accountingCases = [
  [Settlement.Settled, 600, Balance.Settled],
  [Settlement.Settled, 0, Balance.Settled],
  [Settlement.Released, 0, Balance.NotDispatched],
] as const;
const accountingOutcomes = it.each(accountingCases);
accountingOutcomes(
  'keeps the pending hold for %s %i, then changes only current accounting', pendingAccounting);

async function conflictingAccounting()
{
  const { budget, permitId, anchor, saved, logger } = await accountingFixture();
  const original = await savedRecord(anchor.id);
  await budget.settleRecorded(permitId, saved.id);
  const unmatched = event(AuditEvent.Observed, `effect-${permitId}`, {
    permitId, outcome: AuditOutcome.Success, costCents: 900, tool: canary, destination: canary,
  });
  await append(unmatched);
  await budget.settleRecorded(permitId, saved.id);
  await runner.run(budgets);
  const accountingCheck = expect((await accountingRecord(anchor.id)).currentAccounting);
  accountingCheck.toMatchObject({
    state: AuditOutcome.Unknown, heldCents: 0, settledCents: 600 });
  // The original Astra tariff prices this long input at 899.84 cents.
  await budget.effect(permitId, { inputTokens: 473_600, outputTokens: 0 });
  await budget.settleRecorded(permitId, saved.id);
  await runner.run(budgets);
  const revisedBalance = expect((await accountingRecord(anchor.id)).currentAccounting);
  revisedBalance.toMatchObject({
    state: AuditOutcome.Unknown, heldCents: 0, settledCents: 900 });
  // This report rounds to the same 600 cents as the human resolution.
  await budget.effect(permitId, { inputTokens: 315_700, outputTokens: 0 });
  const reports = await history(nats.store, `effect-${permitId}`, 'test');
  const latestReportCheck = expect(reports.at(-1)?.event.data);
  latestReportCheck.toMatchObject({ costCents: 600 });
  await budget.settleRecorded(permitId, saved.id);
  await runner.run(budgets);
  const head = await nats.store.head();
  const appends = vi.spyOn(nats.store, 'append');
  for (const replay of [false, true]) {
    if (replay) {
      await rebuildAuditProjection(db, nats.store, logger);
      await rebuildBudgetProjection(db, nats.store, logger, { verify: true });
    }
    const accountingCheck = expect((await accountingRecord(anchor.id)).currentAccounting);
    accountingCheck.toMatchObject({
      status: Accounting.Current, state: AuditOutcome.Unknown, heldCents: 0, settledCents: 900 });
    await checkSavedRecord(anchor.id, original);
  }
  const appendsCheck = expect(appends);
  appendsCheck.not.toHaveBeenCalled();
  assert.equal(await nats.store.head(), head);
}

it('keeps the largest verified charge under review after a late conflict and replay',
  conflictingAccounting);

async function incompleteAccounting()
{
  const { anchor, saved, permitId, logger } = await accountingFixture();
  const original = await savedRecord(anchor.id);
  const cases = [
    ["UPDATE projection_checkpoints SET sequence = 0 WHERE name = 'model-budgets'",
      [], Accounting.Applying],
    ['DELETE FROM model_budget_calls WHERE silo = $1 AND reservation_id = $2',
      ['test', permitId], Accounting.Applying],
    ['UPDATE model_budget_calls SET permit_id = $3 WHERE silo = $1 AND reservation_id = $2',
      ['test', permitId, 'other'], Accounting.Unavailable],
    ['UPDATE model_budget_calls SET silo = $3 WHERE silo = $1 AND reservation_id = $2',
      ['test', permitId, 'foreign'], Accounting.Applying],
    ["UPDATE audit_entries SET metadata = metadata - 'savedOutcome' WHERE event_id = $1",
      [saved.id], Accounting.Absent],
    ["UPDATE projection_versions SET version = 6 WHERE name = 'model-budgets'", [], Accounting.Unavailable],
  ] as const;
  for (const [sql, parameters, status] of cases) {
    await db.query(sql, [...parameters]);
    const record = await accountingRecord(anchor.id);
    if (status === Accounting.Absent) {
      assert.equal(record.currentAccounting, undefined);
    } else {
      const currentBalanceCheck = expect(record.currentAccounting);
      currentBalanceCheck.toMatchObject({ status });
      currentBalanceCheck.not.toHaveProperty('heldCents');
      currentBalanceCheck.not.toHaveProperty('settledCents');
      await checkSavedRecord(anchor.id, original);
    }
    await rebuildBudgetProjection(db, nats.store, logger);
    await rebuildAuditProjection(db, nats.store, logger);
  }
  const current = (await accountingRecord(anchor.id)).currentAccounting;
  const currentCheck = expect(current);
  currentCheck.toMatchObject({ status: Accounting.Current, state: Balance.Held, heldCents: 0,
    settledCents: null });
  assert.equal(current?.status, Accounting.Current);
  if (current?.status === Accounting.Current) {
    const currentGenerationCheck = expect(current.generation);
    currentGenerationCheck.toBeGreaterThan(0);
  }
  await checkSavedRecord(anchor.id, original);
}

it('withholds money for lagging, missing, foreign, malformed and old projection rows',
  incompleteAccounting);

const accountingAccessCases = [
  [Access.Demotion, false],
  [Access.Demotion, true],
  [Access.Removal, false],
  [Access.Removal, true],
  [Access.Unchanged, false],
  [Access.Unchanged, true],
] as const;

async function accountingLoadAccess(
  change: typeof accountingAccessCases[number][0],
  fail: boolean,
)
{
  const { anchor, saved } = await accountingFixture();
  const query = db.query.bind(db);
  let changed = false;
  async function load<Row extends ProjectionRow, Values extends QueryValues>(
    ...args: PausedRead<Values>
  )
  {
    if (args[0].includes('model_budget_calls') && !changed) {
      changed = true;
      if (change !== Access.Unchanged) {
        let update = event(AuditEvent.RoleChanged, 'member-admin', {
          memberId: Reader.Admin, previousRole: Reader.Admin, newRole: Reader.Member, changedBy: 'owner',
        });
        if (change === Access.Removal) {
          update = event(AuditEvent.Removed, 'member-admin', {
            memberId: Reader.Admin, removedBy: 'owner', reason: accessRemoved,
          });
        }
        await append(update);
      }
      if (fail) {
        throw new Error(canary);
      }
    }
    return query<Row>(...args);
  }
  const databaseQuery = vi.spyOn(db, 'query');
  databaseQuery.mockImplementation(load);
  const response = await app.inject({ url: `/api/org/history/${anchor.id}`, headers: headers() });
  assert.equal(changed, true);
  if (change === Access.Unchanged) {
    assert.equal(response.statusCode, 200);
    const detail = auditDetailSchema.parse(response.json());
    const record = detail.records.find(isResolution)!;
    assert.equal(record.eventId, saved.id);
    const currentBalanceCheck = expect(record.currentAccounting);
    currentBalanceCheck.toMatchObject({ status: fail ? Accounting.Unavailable : Accounting.Current });
  } else {
    const missing = await app.inject({ url: '/api/org/history/missing', headers: headers() });
    assert.equal(response.statusCode, 403);
    assert.equal(missing.statusCode, 403);
    assert.equal(response.body, missing.body);
    assert.equal(response.body, '{"status":"refused"}');
  }
  const responseBodyCheck = expect(response.body);
  responseBodyCheck.not.toContain(canary);
  const logsCheck = expect(logs);
  logsCheck.not.toContain(canary);
}

const accountingAccess = it.each(accountingAccessCases);
accountingAccess(
  'checks current access after accounting loading: %s, failure %s', accountingLoadAccess);

async function expiredAccounting()
{
  const { anchor } = await accountingFixture();
  const query = db.query.bind(db);
  const deadlines: number[] = [];
  async function load<Row extends ProjectionRow, Values extends QueryValues>(
    ...args: PausedRead<Values>
  )
  {
    if (args[0].includes('model_budget_calls')) {
      const deadlineCheck = expect(args[2]?.deadline);
      deadlineCheck.toBeGreaterThan(performance.now());
      deadlines.push(args[2]!.deadline);
      await delay(2100);
    }
    return query<Row>(...args);
  }
  const databaseQuery = vi.spyOn(db, 'query');
  databaseQuery.mockImplementation(load);
  const record = await accountingRecord(anchor.id);
  const deadlinesCheck = expect(deadlines);
  deadlinesCheck.toHaveLength(1);
  const currentBalanceCheck = expect(record.currentAccounting);
  currentBalanceCheck.toMatchObject({ status: Accounting.Unavailable });
  currentBalanceCheck.not.toHaveProperty('heldCents');
  const recordActorCheck = expect(record.actor);
  recordActorCheck.toEqual({ kind: personActor, id: Reader.Admin });
}

it('expires accounting within its deadline before checking current read access', expiredAccounting);
