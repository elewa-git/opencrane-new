/** @file Check access, pagination and replay of a member’s Routine history. */

import assert from 'node:assert/strict';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { z } from 'zod';

import { savedEventFields } from '@opencrane/events-envelope/testing';
import type { EventPayload } from '@opencrane/events-definitions/types';
import { encodeSession } from '@opencrane/auth/session';
import { createStore } from '@opencrane/authz/client';
import { memberAuthorisation } from '@opencrane/authz/members';
import { event, natsFixture } from '@opencrane/event-store/testing';
import { getEventDefinition } from '@opencrane/events/event-lookup';
import type { EventEnvelope } from '@opencrane/events-envelope/types';
import * as models from '@opencrane/models/approvals';
import { createLogger } from '@opencrane/observability';
import { ProjectionRunner } from '@opencrane/projections/runner';
import { rebuildRoutineProjection } from '@opencrane/projections/routine-rebuild';
import { routines } from '@opencrane/projections/routines';
import type { Db, Query } from '@opencrane/projections/db';
import { openfga } from '@opencrane/authz/testing';
import { conversationListCursor } from '@opencrane/conversations/list-cursor';
import { testAuthConfig } from '@opencrane/auth/testing/fixtures';

import { joinedMember, routine } from '../../../../../libs/authz/main/test/routine-fixture.ts';
import { database } from '../../../../../libs/projections/main/test/database.ts';
import { RoutineRecord, RoutineExample, RefusalCase, restartReply } from '../examples.ts';
import { ActorId, AccessRole } from '../../conversations/examples.ts';
import { buildServer } from '../../../src/server.ts';

const firstPage = '';
const historyTimeoutMs = 10_000;
const ordersRoutine = 'orders';
const cancelledRun = 'cancelled';
const missedRun = 'missed';
const successfulRun = 'succeeded';
const unavailablePage = 'unavailable';
const historyOutage = 'history_unavailable';
const acceptedPage = 'ok';
const caseMissing = 'missing';
const caseLagging = 'lagging';
const caseGeneration = 'generation';
const caseRoutine = 'routine';
const caseCheckpoint = 'checkpoint';
const caseFormer = 'former';
const caseRemoved = 'removed';
const caseOutsider = 'outsider';
const caseReassign = 'reassign';
const caseRebuild = 'rebuild';
const caseChat = 'chat';
const refusedPage = 'refused';

const config = testAuthConfig({ expectedOrgId: 'org-test' });
const logger = createLogger('routine-runs-test', { level: 'silent' });
let nats: Awaited<ReturnType<typeof natsFixture>>;
let fga: Awaited<ReturnType<typeof openfga>>;
let storage: Awaited<ReturnType<typeof database>>;
let binding: Awaited<ReturnType<typeof createStore>>;
let runner: ProjectionRunner;
let app: ReturnType<typeof buildServer>;
let db: Db;
let serial = 0;
let logs: string[];

/** Capture test diagnostics so a refusal cannot disclose the private input. */
function write(line: string)
{
  logs.push(line);
}

/** Treat each signed session subject as its member identifier. */
function memberId(_silo: string, _issuer: string, sub: string)
{
  return Promise.resolve(sub);
}

/** Give each run a stable actor, position and timestamp for pagination. */
function record(type: string, overrides: EventPayload = {}): EventEnvelope
{
  const example = getEventDefinition(type)?.example;
  if (!example || typeof example !== 'object')
    throw new Error('Missing example');
  const data: EventPayload = { ...example, ...overrides };
  const candidate = data['actorId'];
  const actor = typeof candidate === 'string' ? candidate : undefined;
  const principal = { kind: actor ? RoutineExample.Human : RoutineExample.System,
    id: actor ?? RoutineExample.Server };
  return { ...event(`record-${++serial}`, RoutineExample.RoutineStream, type), data, principal,
    source: RoutineExample.Server, commandId: `change-${serial}`,
    time: new Date(Date.UTC(2026, 9, 11, 7, 0, serial)).toISOString() };
}

/** Add the event and optionally let the projection catch up. */
async function save(saved: EventEnvelope, project = true)
{
  await nats.seed([saved]);
  const auth = memberAuthorisation(binding, nats.store);
  if (auth.handler.eventTypes.includes(saved.type))
    await auth.handler.handle(saved, db);
  if (project)
    await runner.run(routines);
}

/** Start the backing services and prepare a visible Routine with an owner. */
async function setup()
{
  serial = 0;
  logs = [];
  storage = await database('pg');
  db = storage.db;
  nats = await natsFixture();
  fga = await openfga();
  binding = await createStore(fga.apiUrl, RoutineExample.Silo);
  runner = new ProjectionRunner(db, nats.reader, logger);
  await runner.initialise(routines);
  for (const actor of [ActorId.Alice, AccessRole.Admin, ActorId.Bob]) await save(joinedMember(actor));
  const owner = joinedMember(AccessRole.Owner);
  await save({ ...owner, data: { ...savedEventFields.parse(owner.data), role: AccessRole.Owner } });
  await save(record(RoutineRecord.Created, { status: RoutineExample.Active }));
  const memberReads = { silo: RoutineExample.Silo, store: nats.store, binding, db, feed: { memberId } };
  app = buildServer(config, { memberReads, logDestination: { write } });
  app.log.level = 'info';
}

/** Release the request server and all disposable dependencies. */
async function cleanup()
{
  vi.restoreAllMocks();
  await app?.close();
  await fga?.close();
  await nats?.close();
  await storage?.close();
}
beforeEach(setup, 30_000);
afterEach(cleanup);

/** Request a page as the selected member using a real session cookie. */
function request(query = firstPage, actor: string = ActorId.Alice, routineId: string = ordersRoutine)
{
  const session = { sub: actor, orgId: 'org-test', roles: [], authTime: 1790856000, exp: 2000000000 };
  const headers = { cookie: `${config.cookieName}=${encodeSession(config, session)}` };
  return app.inject({ method: 'GET', url: `/api/routines/${routineId}/runs?${query}`, headers });
}

const occurrence = z.string();
const historyIdentity = z.object({ occurrenceId: occurrence.min(1) });
const historyRecord = historyIdentity.catchall(z.json());
const integer = z.int();
const position = integer.nonnegative();
const historyPage = z.strictObject({
  rows: z.array(historyRecord),
  next: z.nullable(z.string()),
  sequence: position,
  generation: position,
  executionAvailable: z.literal(false),
});
const ownSchedules = z.object({ rows: z.array(savedEventFields) });

/** Read a successful page and check the response and logs for private fields. */
async function page(query = firstPage, actor: string = ActorId.Alice)
{
  const response = await request(query, actor);
  assert.equal(response.statusCode, 200);
  assert.equal(response.headers['cache-control'], 'no-store');
  assert.doesNotMatch(response.body + logs.join(''),
    /private-canary|ciphertext|key:1|orders-bot|conversationId|resultReference|Cents/u);
  const result = historyPage.parse(response.json());
  assert.equal(result.executionAvailable, false);
  return result;
}

/** Keep completed, skipped and missed occurrences ordered after replay. */
async function mixedPages()
{
  const expected: string[] = [];
  const due = record(RoutineRecord.Due);
  await save(due);
  const duePosition = await nats.store.head();
  expected.push(RoutineExample.Occurrence);
  const activated = record('routine.run_activation_admitted');
  await save(activated);
  const stopped = record('routine.run_stop_requested');
  await save(stopped);
  for (let index = 0; index < 60; index++) {
    const occurrenceId = `skip-${index}`;
    await save(record('routine.occurrence_skipped', { occurrenceId }));
    expected.push(occurrenceId);
  }
  await save(record('routine.occurrences_missed', { count: 100_000 }));
  expected.push('missed:1:2026-10-09:2026-10-10');
  const finished = record(RoutineRecord.Finished, {
    resultReference: { eventId: 'private-canary', position: 1 } });
  await save(finished);
  const before = await nats.store.head();
  const append = vi.spyOn(nats.store, 'append');
  const approval = vi.spyOn(models, 'readApproval');
  const first = await page('limit=50', AccessRole.Admin);
  assert.equal(first.rows.length, 50);
  const rest = await page(`continuation=${first.next}`);
  const rows = [...first.rows, ...rest.rows];

  /** Compare occurrence identifiers independently of the rest of the returned row. */
  function identity(row: z.infer<typeof historyRecord>)
  {
    return row['occurrenceId'];
  }
  const mapCheck = expect(rows.map(identity));
  mapCheck.toEqual(expected);
  assert.equal(rest.next, null);
  const responseCheck = expect(rows[0]);
  responseCheck.toMatchObject({ eventId: due.id, position: duePosition, recordedAt: due.time,
    activatedAt: activated.time, stopRequestedAt: stopped.time,
    finishedAt: finished.time, outcome: cancelledRun });
  const atCheck = expect(rows.at(-1));
  atCheck.toMatchObject({ kind: missedRun, count: 100_000 });
  assert.equal((await page()).rows.length, 20);
  const ownerRows = expect((await page('limit=50', AccessRole.Owner)).rows);
  ownerRows.toEqual(first.rows);
  await save({ ...finished, id: 'later-result', commandId: 'later-result',
    data: { ...savedEventFields.parse(finished.data), outcome: successfulRun } });
  await save({ ...due, id: 'repeat-due', commandId: 'repeat-due' });
  assert.deepEqual((await page('limit=50')).rows, first.rows);
  await rebuildRoutineProjection(db, nats.reader, logger, { verify: true });
  assert.deepEqual((await page('limit=50')).rows, first.rows);
  assert.equal((await request(`continuation=${first.next}`)).statusCode, 409);
  const appendCheck = expect(append);
  appendCheck.not.toHaveBeenCalled();
  const approvalCheck = expect(approval);
  approvalCheck.not.toHaveBeenCalled();
  assert.equal(await nats.store.head(), before + 2);
}
it('pages mixed records, keeps ranges compact and preserves order and first results on replay',
  mixedPages, 30_000);

/** Save a due occurrence followed by its matching completion. */
async function completeRun(occurrenceId: string)
{
  const binding = { occurrenceId, rootId: `root-${occurrenceId}`,
    conversationId: `conversation-${occurrenceId}`, messageId: `message-${occurrenceId}`,
    turnId: `turn-${occurrenceId}` };
  const due = record(RoutineRecord.Due, binding);
  const finished = record(RoutineRecord.Finished, binding);
  await save(due);
  await save(finished);
  return finished;
}

/** Read the member’s list independently from the run history. */
async function ownRoutineList()
{
  const session = { sub: ActorId.Alice, orgId: 'org-test', roles: [],
    authTime: 1790856000, exp: 2000000000 };
  const headers = { cookie: `${config.cookieName}=${encodeSession(config, session)}` };
  const response = await app.inject({ method: 'GET', url: '/api/routines?view=mine', headers });
  assert.equal(response.statusCode, 200);
  const result = ownSchedules.parse(response.json());
  assert.equal(result.rows.length, 1);
  return result.rows;
}

/** Keep a duplicate result from replacing the first saved outcome. */
async function lateTerminalRecord()
{
  const firstFinished = await completeRun('run-a');
  const secondFinished = await completeRun('run-b');
  const listBefore = await ownRoutineList();
  const before = await page();
  assert.equal(before.rows.length, 2);
  const responseCheck = expect(before.rows[0]);
  responseCheck.toMatchObject({ occurrenceId: 'run-a', outcome: cancelledRun,
    finishedAt: firstFinished.time });
  const secondRun = expect(before.rows[1]);
  secondRun.toMatchObject({ occurrenceId: 'run-b', outcome: cancelledRun,
    finishedAt: secondFinished.time });
  const late = record(RoutineRecord.Finished, {
    ...savedEventFields.parse(firstFinished.data), outcome: successfulRun });
  await save(late);
  const after = await page();
  const rowsCheck = expect(after.rows);
  rowsCheck.toEqual(before.rows);
  const ownRoutineListCheck = expect(await ownRoutineList());
  ownRoutineListCheck.toEqual(listBefore);
  assert.equal((await request('', ActorId.Bob)).statusCode, 403);
  await rebuildRoutineProjection(db, nats.reader, logger, { verify: true });
  const rebuilt = await page();
  const afterRebuild = expect(rebuilt.rows);
  afterRebuild.toEqual(before.rows);
  const ownRoutineListCheckAgain = expect(await ownRoutineList());
  ownRoutineListCheckAgain.toEqual(listBefore);
  assert.equal((await request('', ActorId.Bob)).statusCode, 403);
}
it('keeps both first outcomes readable after an older run finishes again and after rebuild',
  lateTerminalRecord);

const changedRunBindings = [
  ['rootId', 'other-root'],
  ['conversationId', 'other-conversation'],
  ['messageId', 'other-message'],
  ['turnId', 'other-turn'],
  ['definitionRevision', 2],
  ['scheduleRevision', 2],
  ['controlRevision', 2],
] as const;

/** Ignore a later result that cannot refer to the original run. */
async function invalidLateTerminalRecord(field: string, value: string | number)
{
  const firstFinished = await completeRun('run-a');
  await completeRun('run-b');
  const before = await page();
  assert.equal(before.rows.length, 2);
  const late = record(RoutineRecord.Finished, {
    ...savedEventFields.parse(firstFinished.data), [field]: value });
  await save(late, false);
  // Check access directly so a lagging projection cannot hide a missing binding check.
  const auth = memberAuthorisation(binding, nats.store);
  const saved = await auth.loadRoutineAccess(ActorId.Alice, ordersRoutine);
  const checkCheck = expect(await saved.check('read_metadata'));
  checkCheck.toEqual({ allowed: false,
    status: unavailablePage, reason: historyOutage });
  const denied = await auth.loadRoutineAccess(ActorId.Bob, ordersRoutine);
  const checkCheckAgain = expect(await denied.check('read_metadata'));
  checkCheckAgain.toEqual({ allowed: false, status: acceptedPage });
}
it.each(changedRunBindings)('refuses a late terminal record with a changed %s',
  invalidLateTerminalRecord);

/** Bind a continuation to its original Routine and projection generation. */
async function continuations()
{
  for (let index = 0; index < 3; index++) {
    await save(record('routine.occurrence_skipped', { occurrenceId: `skip-${index}` }));
  }
  const first = await page('limit=1');
  const foreign = conversationListCursor(config.cookieSecret, ['routine-runs', 'foreign', ordersRoutine]);
  for (const continuation of ['changed', `${first.next}x`, foreign.next([0, 1])]) {
    const changed = await request(`continuation=${continuation}`);
    assert.equal(changed.statusCode, 409);
    restartReply.parse(changed.json());
  }
  const created = routine(RoutineRecord.Created);
  const other = { ...created, id: RoutineExample.Other, commandId: RoutineExample.Other, subject: 'routine-other',
    data: { ...savedEventFields.parse(created.data), routineId: RoutineExample.Other } };
  await save(other);
  assert.equal((await request(`continuation=${first.next}`, ActorId.Alice, RoutineExample.Other)).statusCode, 409);
  for (const query of ['limit=51', 'limit=0', 'limit=1.5', 'limit=2&limit=3', 'extra=1']) {
    assert.equal((await request(query)).statusCode, 400);
  }
}
it('requires restart for altered and foreign continuations and rejects invalid bounds', continuations);

/** Refuse an incomplete or stale projection rather than claiming there are no runs. */
async function unavailable(kind: string)
{
  if (kind === caseMissing)
    await db.query('DROP TABLE routine_occurrences');
  if (kind === caseLagging)
    await save(record('routine.occurrence_skipped'), false);
  if (kind === caseGeneration)
    await db.query('DELETE FROM projection_generations');
  if (kind === caseRoutine)
    await db.query('DROP TABLE routines');
  if (kind === caseCheckpoint)
    await db.query('DELETE FROM projection_checkpoints');
  const response = await request();
  assert.equal(response.statusCode, 503);
  const jsonCheck = expect(response.json());
  jsonCheck.toEqual({ status: unavailablePage });
}
it.each([caseMissing, caseLagging, caseGeneration, caseRoutine, caseCheckpoint])('never reports an empty %s projection', unavailable);

/** Ensure each blocked read ends before the caller’s deadline. */
async function locked(table: string)
{
  const acquired = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();

  /** Hold the selected table until the history request has finished. */
  async function hold(tx: Query)
  {
    await tx.query(`LOCK TABLE ${table} IN ACCESS EXCLUSIVE MODE`);
    acquired.resolve();
    await release.promise;
  }
  const pending = db.transaction(hold);
  await acquired.promise;
  try {
    const response = await request();
    assert.equal(response.statusCode, 503);
    const jsonCheck = expect(response.json());
    jsonCheck.toEqual({ status: unavailablePage });
  } finally {
    release.resolve();
    await pending;
  }
  const responseCheck = expect((await page()).rows);
  responseCheck.toEqual([]);
}
it.each(['routine_occurrences', 'projection_checkpoints', 'projection_generations'])(
  'bounds blocked %s reads before checking access', locked, 15_000);

/** Give an unauthorised reader the same response during normal operation and outages. */
async function refusal(kind: string)
{
  let actor: string = ActorId.Bob;
  if (kind === caseFormer) {
    await save(routine(RoutineRecord.Reassigned, ActorId.Bob));
    actor = ActorId.Alice;
  }
  if (kind === caseRemoved) {
    await save(event(caseRemoved, RoutineExample.MemberStream, 'member.removed'));
    actor = ActorId.Alice;
  }
  if (kind === RefusalCase.Demoted) {
    const demotion = { ...event(RefusalCase.Demoted, 'member-admin', 'member.role_changed'),
      data: { memberId: AccessRole.Admin, previousRole: AccessRole.Admin, newRole: AccessRole.Member, changedBy: AccessRole.Owner } };
    await save(demotion);
    actor = AccessRole.Admin;
  }
  if (kind === caseOutsider)
    actor = caseOutsider;
  const missing = await request('', actor, caseMissing);
  assert.equal(missing.statusCode, 403);
  assert.equal((await request('', actor)).body, missing.body);
  assert.equal((await request('continuation=changed', actor)).body, missing.body);
  const read = nats.store.readStream.bind(nats.store);

  /** Interrupt history loading only for the requested Routine. */
  async function* fail(subject: string, from?: number, deadline?: number)
  {
    if (subject === RoutineExample.RoutineStream)
      throw new Error('private-canary');
    yield* read(subject, from, deadline);
  }
  const readStreamSpy = vi.spyOn(nats.store, 'readStream');
  readStreamSpy.mockImplementation(fail);
  assert.equal((await request('', AccessRole.Owner)).statusCode, 503);
  assert.equal((await request('', actor)).body, missing.body);
  await db.query('DROP TABLE routine_occurrences');
  assert.equal((await request('', actor)).body, missing.body);
  const joinCheck = expect(logs.join(''));
  joinCheck.not.toContain('private-canary');
}
it.each(['ordinary', caseFormer, caseRemoved, RefusalCase.Demoted, caseOutsider])(
  'gives equal refusals to %s readers after successful and failed loading', refusal);

/** Recheck access and generation after fetching the selected page. */
async function duringPage(kind: string)
{
  const original = db.query.bind(db);

  /** Keep the original query limits and interleave the selected change during the read. */
  async function query<Parameter>(
    sql: string, values?: Parameter[], options?: Parameters<Query['query']>[2],
  )
  {
    if (options)
      assert.ok(options.deadline <= performance.now() + historyTimeoutMs);
    const result = await original(sql, values, options);
    if (sql.includes('FROM routine_occurrences')) {
      assert.equal(values?.at(-1), 21);
      if (kind === caseReassign)
        await nats.seed([routine(RoutineRecord.Reassigned, ActorId.Bob)]);
      if (kind === caseRebuild)
        await rebuildRoutineProjection(db, nats.reader, logger);
      if (kind === caseChat)
        await nats.seed([event(caseChat, 'conversation-unrelated')]);
    }
    return result;
  }
  const querySpy = vi.spyOn(db, 'query');
  querySpy.mockImplementation(query);
  const response = await request();
  const expected: Record<string, number> = { reassign: 403, rebuild: 409, chat: 200 };
  assert.equal(response.statusCode, expected[kind]);
}
it.each([caseReassign, caseRebuild, caseChat])('checks access and generation after %s during loading', duringPage);

/** Check the history and access deadlines independently. */
async function slowHistory()
{
  const read = nats.store.readStream.bind(nats.store);
  const now = performance.now.bind(performance);
  let elapsed = 0;

  /** Measure the elapsed time controlled by this fixture. */
  function clock()
  {
    return now() + elapsed;
  }
  const nowSpy = vi.spyOn(performance, 'now');
  nowSpy.mockImplementation(clock);

  /** Delay only the routine history while preserving the reader’s time limit. */
  async function* slow(subject: string, from?: number, deadline?: number)
  {
    assert.match(subject, /^(routine-orders|member-alice|ownership-test)$/u);
    assert.ok(deadline && deadline > clock());
    assert.ok(deadline <= clock() + historyTimeoutMs);
    yield* read(subject, from, deadline);
    if (subject === RoutineExample.RoutineStream)
      elapsed += 3000;
  }
  const readStreamSpy = vi.spyOn(nats.store, 'readStream');
  readStreamSpy.mockImplementation(slow);
  const responseCheck = expect((await page()).rows);
  responseCheck.toEqual([]);
}
it('allows slow bounded history without a write deadline or unrelated chat reads', slowHistory);

/** Require a new page if replay replaces the projection during a read. */
async function finalProjectionCheck()
{
  const read = nats.store.readStream.bind(nats.store);

  /** Rebuild the projection before the request performs its last check. */
  async function* replace(subject: string, from?: number, deadline?: number)
  {
    yield* read(subject, from, deadline);
    if (subject === RoutineExample.RoutineStream)
      await rebuildRoutineProjection(db, nats.reader, logger);
  }
  const readStreamSpy = vi.spyOn(nats.store, 'readStream');
  readStreamSpy.mockImplementation(replace);
  assert.equal((await request()).statusCode, 409);
}
it('requires restart when replay replaces the projection during history loading', finalProjectionCheck);

/** Respect a removal even if the final database check fails. */
async function latestMembership()
{
  const original = db.query.bind(db);
  let progressReads = 0;

  /** Keep the original query limits and interleave the selected change during the read. */
  async function query<Parameter>(
    sql: string, values?: Parameter[], options?: Parameters<Query['query']>[2],
  )
  {
    const result = await original(sql, values, options);
    if (sql.includes('JOIN routines')) {
      progressReads += 1;
      if (progressReads === 2) {
        await nats.seed([event(caseRemoved, RoutineExample.MemberStream, 'member.removed')]);
        throw new Error('private-canary');
      }
    }
    return result;
  }
  const querySpy = vi.spyOn(db, 'query');
  querySpy.mockImplementation(query);
  const response = await request();
  assert.equal(response.statusCode, 403);
  const jsonCheck = expect(response.json());
  jsonCheck.toEqual({ status: refusedPage });
  const joinCheck = expect(logs.join('') + response.body);
  joinCheck.not.toContain('private-canary');
}
it('loads current membership after the final projection check even when it fails', latestMembership);

/** Refuse the previous owner before the updated access projection arrives. */
async function finalReassignment()
{
  const original = db.query.bind(db);
  let progressReads = 0;

  /** Keep the original query limits and interleave the selected change during the read. */
  async function query<Parameter>(
    sql: string, values?: Parameter[], options?: Parameters<Query['query']>[2],
  )
  {
    const result = await original(sql, values, options);
    if (sql.includes('JOIN routines') && ++progressReads === 2) {
      await nats.seed([routine(RoutineRecord.Reassigned, ActorId.Bob)]);
    }
    return result;
  }
  const querySpy = vi.spyOn(db, 'query');
  querySpy.mockImplementation(query);
  const response = await request();
  assert.equal(response.statusCode, 403);
  const jsonCheck = expect(response.json());
  jsonCheck.toEqual({ status: refusedPage });
}
it('refuses reassignment during the final page check before IAM catches up', finalReassignment);
