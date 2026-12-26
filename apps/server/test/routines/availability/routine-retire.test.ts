import assert from 'node:assert/strict';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { createStore } from '@opencrane/authz/client';
import { memberAuthorisation } from '@opencrane/authz/members';
import { rebuildMembers } from '@opencrane/authz/rebuild';
import type { AppendCommand, StoredEvent } from '@opencrane/event-store/contract';
import { event, failingPublishStore } from '@opencrane/event-store/testing';
import { foldRoutine, type RoutineState } from '@opencrane/events/routine-fold';
import { getEventDefinition } from '@opencrane/events/event-lookup';
import { openfga } from '../../../../../libs/authz/main/test/services.ts';
import { joinedMember, routine } from '../../../../../libs/authz/main/test/routine-fixture.ts';
import { database } from '../../../../../libs/projections/main/test/database.ts';
import { shortDuplicateWindowFixture, waitForDuplicateWindow }
  from '../../support/process/events/duplicate-window.ts';
import { retireRoutine } from '../../../src/routines/management/routine-retire.ts';

import { AccessRole, ActorId } from '../../conversations/examples.ts';
import { MemberRecord } from '../../people/wire/membership.ts';
import { RoutineRecord, RoutineExample, RefusalCase } from '../examples.ts';

let nats: Awaited<ReturnType<typeof shortDuplicateWindowFixture>>;
let fga: Awaited<ReturnType<typeof openfga>>;
let binding: Awaited<ReturnType<typeof createStore>>;
let input: { changeId: string; routineId: string; expectedPosition: number;
  expectedDefinitionRevision: number; expectedScheduleRevision: number;
  expectedControlRevision: number };
function noSql(): never
{
  throw new Error('No SQL writes');
}
const db = { query: noSql };

async function setup()
{
  nats = await shortDuplicateWindowFixture();
  fga = await openfga();
  binding = await createStore(fga.apiUrl, RoutineExample.Silo);
  const auth = memberAuthorisation(binding, nats.store);
  const members = [ActorId.Alice, AccessRole.Admin, ActorId.Bob].map(joinedMember);
  const created = routine('routine.created');
  if (!created.data || typeof created.data !== 'object') {
    throw new Error('Missing definition');
  }
  const saved = { ...created, data: { ...created.data, status: RoutineExample.Active } };
  const events = [...members, saved];
  await nats.seed(events);
  for (const record of events) {
    await auth.handler.handle(record, db);
  }
  input = { changeId: 'orders:retire-1', routineId: 'orders',
    expectedPosition: await nats.store.head(RoutineExample.RoutineStream),
    expectedDefinitionRevision: 1, expectedScheduleRevision: 1, expectedControlRevision: 1 };
}
async function cleanup()
{
  vi.restoreAllMocks();
  await fga?.close();
  await nats?.close();
}
beforeEach(setup, 30_000);
afterEach(cleanup);

async function rows()
{
  const saved: StoredEvent[] = [];
  for await (const row of nats.store.readStream(RoutineExample.RoutineStream)) {
    saved.push(row);
  }
  return saved;
}
function retire(memberId: string = ActorId.Alice, request = input)
{
  return retireRoutine(nats.store, binding, memberId, request);
}
async function savesOneRetirement(status: string)
{
  if (status === RoutineExample.Paused) {
    const paused = routine(RoutineRecord.Paused);
    await nats.seed([paused]);
    input.expectedPosition = await nats.store.head(RoutineExample.RoutineStream);
    input.expectedControlRevision = 2;
  }
  const before = await nats.store.head();
  const [result, concurrent] = await Promise.all([retire(), retire()]);
  assert.deepEqual(concurrent, result);
  assert.equal(result.status, RoutineExample.Confirmed);
  assert.equal(result.changeId, input.changeId);
  assert.equal(typeof result.eventId, 'string');
  assert.equal(result.position, before + 1);
  await applyRetirement();
  assert.deepEqual(await retire(), result);
  const saved = await rows();
  assert.equal(saved.length, status === RoutineExample.Paused ? 3 : 2);
  assert.deepEqual(saved.at(-1)?.event.data, { version: 1, routineId: 'orders',
    definitionRevision: 1, scheduleRevision: 1,
    controlRevision: input.expectedControlRevision + 1, actorId: ActorId.Alice,
    source: AccessRole.Owner, reason: RoutineExample.OwnerRequested, affectedRun: null,
    next: null });
  let replayed: RoutineState | undefined;
  for (const row of saved) {
    replayed = foldRoutine(replayed, row.event);
  }
  assert.equal(replayed?.status, RoutineExample.Retired);
  assert.equal(replayed?.executionAvailable, false);
  assert.equal(replayed?.activeRun, null);
  assert.equal(await nats.store.head(), before + 1);
  assert.doesNotMatch(JSON.stringify(result), /ciphertext|key:1|instructions/u);
}
it.each([RoutineExample.Active, RoutineExample.Paused])(
  'retires an %s routine once without any execution events', savesOneRetirement);

async function recoversLostReply()
{
  await occupy();
  const append = nats.store.append.bind(nats.store);
  async function loseReply(change: AppendCommand): Promise<never>
  {
    await append(change);
    throw new Error('private upstream detail');
  }
  const appendSpy = vi.spyOn(nats.store, 'append');
  appendSpy.mockImplementationOnce(loseReply);
  const refusal = expect(retire());
  await refusal.rejects.toThrow('Routine retirement unavailable');
  await waitForDuplicateWindow(nats);
  await nats.stop();
  await nats.restart();
  const saved = await rows();
  await applyRetirement();
  const result = await retire();
  assert.equal(result.eventId, saved[2]?.event.id);
  assert.equal(result.position, saved[2]?.sequence);
  assert.equal((await rows()).length, 3);
}
it('recovers a lost committed reply after deduplication expires and NATS restarts',
  recoversLostReply, 30_000);

async function conflicts()
{
  await retire();
  await applyRetirement();
  const refusal = expect(retire(ActorId.Bob));
  await refusal.rejects.toThrow(new Error('Routine retirement refused'));
  const refusal2 = expect(retire(AccessRole.Admin));
  await refusal2.rejects.toThrow(new Error('Routine retirement refused'));
  const changes = [ { routineId: RoutineExample.Other }, { expectedDefinitionRevision: 2 },
    { expectedScheduleRevision: 2 }, { expectedControlRevision: 2 },
    { expectedPosition: 0 } ];
  for (const change of changes) {
    const refusal = expect(retire(ActorId.Alice, { ...input, ...change }));
    await refusal
      .rejects.toThrow('Routine retirement conflict');
  }
  const newChange = { ...input, changeId: 'orders:another-change',
    expectedPosition: await nats.store.head(RoutineExample.RoutineStream), expectedControlRevision: 2 };
  const refusal3 = expect(retire(ActorId.Alice, newChange));
  await refusal3.rejects.toThrow('Routine retirement refused');
  assert.equal((await rows()).length, 2);
}
it('binds the original id to actor, target, revisions and position', conflicts);

const unreadableCases: [string, string][] = [
  [ActorId.Bob, RoutineExample.Active],
  [ActorId.Bob, RoutineExample.Retired],
  [RefusalCase.RemovedOwner, RoutineExample.Active],
  [RefusalCase.RemovedOwner, RoutineExample.Retired],
];

async function hidesUnreadableHistory(caller: string, status: string)
{
  if (status === RoutineExample.Retired) {
    await retire();
    await applyRetirement();
  }
  let memberId = caller;
  if (caller === RefusalCase.RemovedOwner) {
    memberId = ActorId.Alice;
    const removed = event('removed-alice', RoutineExample.MemberStream, MemberRecord.Removed);
    await nats.seed([removed]);
  }
  const auth = memberAuthorisation(binding, nats.store);
  const access = await auth.routine(memberId, input.routineId, 'read_metadata');
  assert.equal(access.allowed, false);
  const before = await nats.store.head();
  const savedBefore = await rows();
  const append = vi.spyOn(nats.store, 'append');
  const revisions = [
    {},
    { expectedDefinitionRevision: 2 },
    { expectedScheduleRevision: 2 },
    { expectedControlRevision: 2 },
    { expectedPosition: 0 },
  ];
  const changeIds = [input.changeId, 'orders:unknown-change'];
  for (const changeId of changeIds) {
    for (const revision of revisions) {
      const request = { ...input, ...revision, changeId };
      const refusedRetirement = expect.soft(retire(memberId, request));
      await refusedRetirement.rejects.toThrow(new Error('Routine retirement refused'));
    }
  }
  assert.equal(append.mock.calls.length, 0);
  assert.deepEqual(await rows(), savedBefore);
  assert.equal(await nats.store.head(), before);
}
it.each(unreadableCases)(
  'gives %s the same refusal and no receipt for an unreadable %s routine',
  hidesUnreadableHistory);

async function rejectsReplacement()
{
  for (const extra of [{ actorId: ActorId.Bob }, { definition: {} }, { reason: RoutineExample.Other }]) {
    const refusal = expect(retire(ActorId.Alice, { ...input, ...extra }));
    await refusal.rejects.toThrow();
  }
  for (const member of [AccessRole.Admin, ActorId.Bob, 'outsider']) {
    const refusal = expect(retire(member));
    await refusal.rejects.toThrow('Routine retirement refused');
  }
  assert.equal((await rows()).length, 1);
}
it('refuses replacement facts, metadata-only admins and non-owners', rejectsReplacement);

async function refusesSavedChanges(type: string)
{
  let saved = routine(type, ActorId.Bob);
  if (type === MemberRecord.Removed) {
    saved = event('removed-alice', RoutineExample.MemberStream, type);
  }

  await nats.seed([saved]);
  input.expectedPosition = await nats.store.head(RoutineExample.RoutineStream);
  input.expectedDefinitionRevision = type === RoutineRecord.Reassigned ? 2 : 1;
  input.expectedControlRevision = type === RoutineRecord.Reassigned ? 2 : 1;
  const before = await nats.store.head();
  const refusal = expect(retire());
  await refusal.rejects.toThrow('Routine retirement refused');
  assert.equal(await nats.store.head(), before);
}
it.each([RoutineRecord.Reassigned, RoutineRecord.Retired, MemberRecord.Removed])(
  'refuses saved %s even before IAM catches up', refusesSavedChanges);

async function refusesLegacy()
{
  const saved = routine('routine.created');
  const legacy = { ...saved, id: 'legacy', commandId: 'legacy', subject: 'routine-old',
    data: { routineId: 'old', assistantId: 'assistant', schedule: '* * * * *',
      createdBy: ActorId.Alice } };
  await nats.seed([legacy]);
  const request = { ...input, routineId: 'old', changeId: 'old:retire',
    expectedPosition: await nats.store.head('routine-old') };
  const refusal = expect(retire(ActorId.Alice, request));
  await refusal.rejects.toThrow('Routine retirement refused');
}
it('refuses a legacy routine', refusesLegacy);

async function missingReceiptAndOutage()
{
  const unprojected = routine(RoutineRecord.Reassigned, ActorId.Alice, 'same-owner');
  await nats.seed([unprojected]);
  input.expectedPosition = await nats.store.head(RoutineExample.RoutineStream);
  input.expectedDefinitionRevision = 2;
  input.expectedControlRevision = 2;
  const refusal = expect(retire());
  await refusal.rejects.toThrow('Routine retirement refused');
  const auth = memberAuthorisation(binding, nats.store);
  await auth.handler.handle(unprojected, db);
  await fga.pause();
  const refusal2 = expect(retire());
  await refusal2.rejects.toThrow('Routine retirement refused');
  await fga.resume();
  assert.equal((await rows()).length, 2);
}
it('requires exact IAM receipts and refuses an IAM outage', missingReceiptAndOutage, 30_000);

async function queuedChange(type: string)
{
  const append = nats.store.append.bind(nats.store);
  async function changeBeforeAppend(change: AppendCommand)
  {
    let saved = routine(RoutineRecord.Reassigned, ActorId.Bob);
    if (type === MemberRecord.Removed) {
      saved = event('removed-alice', RoutineExample.MemberStream, type);
    }
    await nats.seed([saved]);
    return append(change);
  }
  const appendSpy = vi.spyOn(nats.store, 'append');
  appendSpy.mockImplementationOnce(changeBeforeAppend);
  const refusal = expect(retire());
  await refusal.rejects.toThrow();
  const saved = await rows();
  function isRetirement(row: StoredEvent)
  {
    return row.event.type === RoutineRecord.Retired;
  }
  assert.equal(saved.some(isRetirement), false);
}
it.each([RoutineRecord.Reassigned, MemberRecord.Removed])(
  'refuses %s while the append is queued', queuedChange);

async function keepsOriginalDeadline()
{
  const started = performance.now();
  const nowSpy = vi.spyOn(performance, 'now');
  const clock = nowSpy.mockReturnValue(started);
  const append = nats.store.append.bind(nats.store);
  async function expireBeforeAppend(change: AppendCommand)
  {
    assert.equal(typeof change.checkAccess, 'function');
    assert.equal(change.historyChecked, true);
    const deadline = change.deadline!;
    assert.equal(deadline, started + 2000);
    clock.mockReturnValue(started + 2001);
    return append(change);
  }
  const appendSpy = vi.spyOn(nats.store, 'append');
  appendSpy.mockImplementationOnce(expireBeforeAppend);
  const refusal = expect(retire());
  await refusal.rejects.toThrow('Routine retirement unavailable');
  vi.restoreAllMocks();
  assert.equal((await rows()).length, 1);
}
it('keeps the original two-second deadline at append', keepsOriginalDeadline);

async function loadsHistoryFirst()
{
  const read = nats.store.readStream.bind(nats.store);
  const head = nats.store.head.bind(nats.store);
  let writeStarted = false;
  const now = performance.now.bind(performance);
  let elapsed = 0;
  function delayedNow()
  {
    return now() + elapsed;
  }
  const nowSpy = vi.spyOn(performance, 'now');
  nowSpy.mockImplementation(delayedNow);
  async function recordHead(subject?: string, deadline?: number)
  {
    writeStarted = true;
    return head(subject, deadline);
  }
  async function* recordRead(subject: string, from?: number, deadline?: number)
  {
    assert.equal(writeStarted, false);
    yield* read(subject, from, deadline);
    elapsed += 3000;
  }
  const headSpy = vi.spyOn(nats.store, 'head');
  headSpy.mockImplementation(recordHead);
  const readStreamSpy = vi.spyOn(nats.store, 'readStream');
  readStreamSpy.mockImplementation(recordRead);
  await retire();
}
it('loads routine and member history before the short check and never reads it again',
  loadsHistoryFirst);

async function replaysSavedRetirement()
{
  const occupied = await occupy();
  await retire();
  await applyRetirement();
  const options = { verifyAgainst: binding };
  const rebuilt = await rebuildMembers(fga.apiUrl, RoutineExample.Silo, nats.reader, options);
  assert.equal(rebuilt.verified, true);
  const auth = memberAuthorisation(rebuilt.binding, nats.store);
  for (const member of [ActorId.Alice, AccessRole.Admin]) {
    assert.equal((await auth.routine(member, 'orders', 'read_metadata')).allowed, true);
    assert.equal((await auth.routine(member, 'orders', 'manage')).allowed, false);
  }
  assert.equal((await auth.routine(ActorId.Bob, 'orders', 'read_metadata')).allowed, false);
  const storage = await database('pg');
  try {
    const current = await storage.db.query<{ name: string }>('SELECT current_database() AS name');
    const url = new URL(process.env['PG_TEST_URL']!);
    url.pathname = `/${current.rows[0]!.name}`;
    const env = { ...process.env, ...nats.env('projection'), DATABASE_URL: url.href };
    const args = ['--experimental-strip-types', '--experimental-test-module-mocks',
      '--import', './apps/ops/test/support/routine-effects.ts',
      'apps/ops/src/replay.ts', 'routines', '--confirm-routines-stopped'];
    const exec = promisify(execFile);
    const before = await nats.store.head();
    const result = await exec(process.execPath, args, { env });
    assert.ok(result.stdout.includes('PASS: routines'));
    const saved = await storage.db.query<{ state: RoutineState }>('SELECT state FROM routines');
    assert.equal(saved.rows[0]?.state.status, RoutineExample.Retired);
    assert.equal(saved.rows[0]?.state.executionAvailable, false);
    assert.equal(saved.rows[0]?.state.definition?.next, null);
    const runs = await storage.db.query('SELECT * FROM routine_occurrences');
    assert.equal(runs.rows.length, 1);
    assert.deepEqual(saved.rows[0]?.state.activeRun, occupied.data);
    const jobs = await storage.db.query("SELECT tablename FROM pg_tables WHERE schemaname='pgboss'");
    assert.deepEqual(jobs.rows, []);
    assert.equal(await nats.store.head(), before);
    assert.doesNotMatch(result.stdout + result.stderr, /ciphertext|key:1|Forbidden routine/u);
  } finally {
    await storage.close();
  }
}
it('rebuilds the saved retirement with jobs, appends, credentials, wake and calls forbidden',
  replaysSavedRetirement, 30_000);

async function applyRetirement()
{
  const saved = await rows();
  const auth = memberAuthorisation(binding, nats.store);
  await auth.handler.handle(saved.at(-1)!.event, db);
  assert.equal((await auth.routine(ActorId.Alice, 'orders', 'manage')).allowed, false);
}

async function refusesRecoveryWithoutAccess(condition: string)
{
  await retire();
  if (condition !== RefusalCase.MissingReceipt) {
    await applyRetirement();
  }
  if (condition === RefusalCase.Removed) {
    const removed = event('removed-alice', RoutineExample.MemberStream, MemberRecord.Removed);
    await nats.seed([removed]);
  }
  if (condition === RefusalCase.Outage) {
    await fga.pause();
  }
  const append = vi.spyOn(nats.store, 'append');
  const refusal = expect(retire());
  await refusal.rejects.toThrow('Routine retirement refused');
  assert.equal(append.mock.calls.length, 0);
  if (condition === RefusalCase.Outage) {
    await fga.resume();
  }
}
it.each([RefusalCase.MissingReceipt, RefusalCase.Removed, RefusalCase.Outage])(
  'refuses committed recovery with %s', refusesRecoveryWithoutAccess, 30_000);

async function changesDuringPublishRetry(condition: string)
{
  const retry = await failingPublishStore(nats.connection);
  const started = performance.now();
  const nowSpy = vi.spyOn(performance, 'now');
  const clock = nowSpy.mockReturnValue(started);
  async function changeBeforeRetry()
  {
    if (condition === RefusalCase.Expiry) {
      clock.mockReturnValue(started + 2001);
    } else {
      let changed = routine(RoutineRecord.Reassigned, ActorId.Bob);
      if (condition === RefusalCase.Removal) {
        changed = event('removed-alice', RoutineExample.MemberStream, MemberRecord.Removed);
      }
      await nats.seed([changed]);
    }
  }
  retry.failNextPublish(changeBeforeRetry);
  const refusal = expect(retireRoutine(retry.store, binding, ActorId.Alice, input));
  await refusal.rejects.toThrow();
  assert.equal(retry.publishAttempts(), condition === RefusalCase.Reassignment ? 2 : 1);
  vi.restoreAllMocks();
  const saved = await rows();
  function isRetirement(row: StoredEvent)
  {
    return row.event.type === RoutineRecord.Retired;
  }
  assert.equal(saved.some(isRetirement), false);
}
it.each([RefusalCase.Reassignment, RefusalCase.Removal, RefusalCase.Expiry])(
  'refuses %s during publish retry', changesDuringPublishRetry);

async function saveMalformedPrincipal()
{
  const saved = routine(RoutineRecord.Retired);
  const data = { version: 1, routineId: 'orders', definitionRevision: 1,
    scheduleRevision: 1, controlRevision: 2, actorId: ActorId.Alice, source: AccessRole.Owner,
    reason: RoutineExample.OwnerRequested, affectedRun: null, next: null };
  const mismatched = { ...saved, commandId: input.changeId, data };
  await nats.seed([mismatched]);
}

async function refusesMalformedPrincipal(memberId: string)
{
  const auth = memberAuthorisation(binding, nats.store);
  assert.equal((await auth.routine(memberId, 'orders', 'read_metadata')).allowed, true);
  await saveMalformedPrincipal();
  const before = await nats.store.head();
  const append = vi.spyOn(nats.store, 'append');
  const refusal = expect(retire(memberId));
  await refusal.rejects.toThrow(new Error('Routine retirement unavailable'));
  assert.equal(append.mock.calls.length, 0);
  assert.equal(await nats.store.head(), before);
}
it.each([ActorId.Alice, AccessRole.Admin])(
  'reports a saved principal mismatch as unavailable to permitted reader %s',
  refusesMalformedPrincipal);

async function hidesMalformedPrincipal(condition: string)
{
  let memberId = condition;
  if (condition === RefusalCase.RemovedOwner) {
    memberId = ActorId.Alice;
    const removed = event('removed-alice', RoutineExample.MemberStream, MemberRecord.Removed);
    await nats.seed([removed]);
  }
  if (condition === RefusalCase.AccessOutage) {
    memberId = AccessRole.Admin;
    await fga.pause();
  }
  await saveMalformedPrincipal();
  const before = await nats.store.head();
  const append = vi.spyOn(nats.store, 'append');
  const missing = { ...input, routineId: 'missing', changeId: 'missing:retire' };
  try {
    const refusal = expect(retire(memberId, missing));
    await refusal
      .rejects.toThrow(new Error('Routine retirement refused'));
    const refusal2 = expect(retire(memberId));
    await refusal2.rejects.toThrow(new Error('Routine retirement refused'));
    assert.equal(append.mock.calls.length, 0);
    assert.equal(await nats.store.head(), before);
  } finally {
    if (condition === RefusalCase.AccessOutage) {
      await fga.resume();
    }
  }
}
it.each([ActorId.Bob, 'outsider', RefusalCase.RemovedOwner, RefusalCase.AccessOutage])(
  'hides a saved principal mismatch with the missing-routine refusal for %s',
  hidesMalformedPrincipal);

async function occupy()
{
  const type = RoutineRecord.Due;
  const saved = { ...event('occupied', RoutineExample.RoutineStream, type), source: 'opencrane-server',
    principal: { kind: RoutineExample.System, id: 'opencrane-server' },
    data: getEventDefinition(type)!.example };
  await nats.seed([saved]);
  input.expectedPosition = await nats.store.head(RoutineExample.RoutineStream);
  return saved;
}
async function occupiedRetirement()
{
  const occupied = await occupy();
  const before = await nats.store.head();
  const results = await Promise.all([retire(), retire()]);
  assert.deepEqual(results[0], results[1]);
  assert.equal(await nats.store.head(), before + 1);
  const saved = await rows();
  const recordCheck = expect(saved.at(-1)?.event);
  recordCheck.toMatchObject({ type: RoutineRecord.Retired,
    data: { affectedRun: RoutineExample.Occurrence, controlRevision: 2 } });
  let state: RoutineState | undefined;
  for (const row of saved) {
    state = foldRoutine(state, row.event);
  }
  assert.deepEqual(state?.activeRun, occupied.data);
  assert.equal(state?.executionAvailable, false);
  const changedRequests = [{ expectedPosition: 0 }, { expectedDefinitionRevision: 2 },
    { expectedScheduleRevision: 2 }, { expectedControlRevision: 2 }];
  await applyRetirement();
  assert.deepEqual(await retire(), results[0]);
  for (const change of changedRequests) {
    const refusal = expect(retire(ActorId.Alice, { ...input, ...change }));
    await refusal
      .rejects.toThrow('Routine retirement conflict');
  }
  for (const member of [AccessRole.Admin, ActorId.Bob, 'outsider']) {
    for (const change of [{}, { expectedPosition: 0 }, { changeId: 'orders:unknown' }]) {
      const refusal = expect(retire(member, { ...input, ...change }));
      await refusal
        .rejects.toThrow('Routine retirement refused');
    }
  }
  assert.equal(await nats.store.head(), before + 1);
}
it('saves one occupied retire and gives non-owners uniform refusals', occupiedRetirement);
