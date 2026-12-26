import assert from 'node:assert/strict';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { createStore } from '@opencrane/authz/client';
import { memberAuthorisation } from '@opencrane/authz/members';
import type { AppendCommand, StoredEvent } from '@opencrane/event-store/contract';
import { event } from '@opencrane/event-store/testing';
import { foldRoutine, type RoutineState } from '@opencrane/events/routine-fold';
import { getEventDefinition } from '@opencrane/events/event-lookup';
import { openfga } from '../../../../../libs/authz/main/test/services.ts';
import { joinedMember, routine } from '../../../../../libs/authz/main/test/routine-fixture.ts';
import { database } from '../../../../../libs/projections/main/test/database.ts';
import { shortDuplicateWindowFixture, waitForDuplicateWindow }
  from '../../support/process/events/duplicate-window.ts';
import { pauseRoutine } from '../../../src/routines/management/routine-pause.ts';
import { pauseRoutineAfterRemoval } from '../../../src/routines/restrictions/routine-access-pause.ts';
import { readRootStopEvidence } from '@opencrane/models/root-stop-evidence';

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
  input = { changeId: 'orders:pause-1', routineId: 'orders',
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
function pause(memberId: string = ActorId.Alice, request = input)
{
  return pauseRoutine(nats.store, binding, memberId, request);
}
async function savesOnePause()
{
  const before = await nats.store.head();
  const [result, concurrent] = await Promise.all([pause(), pause()]);
  assert.deepEqual(concurrent, result);
  assert.equal(result.status, RoutineExample.Confirmed);
  assert.equal(result.changeId, input.changeId);
  assert.equal(typeof result.eventId, 'string');
  assert.equal(result.position, before + 1);
  assert.deepEqual(await pause(), result);
  const saved = await rows();
  assert.equal(saved.length, 2);
  assert.deepEqual(saved[1]?.event.data, { version: 1, routineId: 'orders',
    definitionRevision: 1, scheduleRevision: 1, controlRevision: 2, actorId: ActorId.Alice,
    source: AccessRole.Owner, reason: RoutineExample.OwnerRequested, affectedRun: null,
    next: { localDate: '2026-10-11', localTime: '09:00', zone: 'Europe/Brussels',
      at: '2026-10-11T07:00:00Z', offsetMinutes: 120 } });
  let replayed: RoutineState | undefined;
  for (const row of saved) {
    replayed = foldRoutine(replayed, row.event);
  }
  assert.equal(replayed?.status, RoutineExample.Paused);
  assert.equal(replayed?.executionAvailable, false);
  assert.equal(replayed?.activeRun, null);
  assert.equal(await nats.store.head(), before + 1);
  assert.doesNotMatch(JSON.stringify(result), /ciphertext|key:1|instructions/u);
}
it('saves one owner pause and replays it without any execution events', savesOnePause);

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
  const refusal = expect(pause());
  await refusal.rejects.toThrow('Routine pause unavailable');
  await waitForDuplicateWindow(nats);
  await nats.stop();
  await nats.restart();
  const saved = await rows();
  const result = await pause();
  assert.equal(result.eventId, saved[2]?.event.id);
  assert.equal(result.position, saved[2]?.sequence);
  assert.equal((await rows()).length, 3);
}
it('recovers a lost committed reply after deduplication expires and NATS restarts',
  recoversLostReply, 30_000);

async function conflicts()
{
  await pause();
  const refusal = expect(pause(ActorId.Bob));
  await refusal.rejects.toThrow('Routine pause refused');
  const changes = [ { routineId: RoutineExample.Other }, { expectedDefinitionRevision: 2 },
    { expectedScheduleRevision: 2 }, { expectedControlRevision: 2 },
    { expectedPosition: 0 }, { changeId: 'orders:another-change' } ];
  for (const change of changes) {
    const refusal = expect(pause(ActorId.Alice, { ...input, ...change }));
    await refusal
      .rejects.toThrow('Routine pause conflict');
  }
  assert.equal((await rows()).length, 2);
}
it('binds the original id to actor, target, revisions and position', conflicts);

async function rejectsReplacement()
{
  for (const extra of [{ actorId: ActorId.Bob }, { definition: {} }, { reason: RoutineExample.Other }]) {
    const refusal = expect(pause(ActorId.Alice, { ...input, ...extra }));
    await refusal.rejects.toThrow();
  }
  for (const member of [AccessRole.Admin, ActorId.Bob, 'outsider']) {
    const refusal = expect(pause(member));
    await refusal.rejects.toThrow('Routine pause refused');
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
  const refusal = expect(pause());
  await refusal.rejects.toThrow('Routine pause refused');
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
  const request = { ...input, routineId: 'old', changeId: 'old:pause',
    expectedPosition: await nats.store.head('routine-old') };
  const refusal = expect(pause(ActorId.Alice, request));
  await refusal.rejects.toThrow('Routine pause refused');
}
it('refuses a legacy routine', refusesLegacy);

async function missingReceiptAndOutage()
{
  const unprojected = routine(RoutineRecord.Reassigned, ActorId.Alice, 'same-owner');
  await nats.seed([unprojected]);
  input.expectedPosition = await nats.store.head(RoutineExample.RoutineStream);
  input.expectedDefinitionRevision = 2;
  input.expectedControlRevision = 2;
  const refusal = expect(pause());
  await refusal.rejects.toThrow('Routine pause refused');
  const auth = memberAuthorisation(binding, nats.store);
  await auth.handler.handle(unprojected, db);
  await fga.pause();
  const refusal2 = expect(pause());
  await refusal2.rejects.toThrow('Routine pause refused');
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
  const refusal = expect(pause());
  await refusal.rejects.toThrow();
  const saved = await rows();
  function isPause(row: StoredEvent)
  {
    return row.event.type === RoutineRecord.Paused;
  }
  assert.equal(saved.some(isPause), false);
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
  const refusal = expect(pause());
  await refusal.rejects.toThrow('Routine pause unavailable');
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
  await pause();
}
it('loads routine and member history before the short check and never reads it again',
  loadsHistoryFirst);

async function replaysSavedPause(access: boolean)
{
  const occupied = await occupy();
  if (access) {
    await accessPause(await removalRequest());
  } else {
    await pause();
  }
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
    assert.equal(saved.rows[0]?.state.status, RoutineExample.Paused);
    assert.equal(saved.rows[0]?.state.executionAvailable, false);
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
it.each([false, true])(
  'rebuilds a pause with all execution effects forbidden, access: %s',
  replaysSavedPause, 30_000);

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
async function occupiedPause()
{
  const occupied = await occupy();
  const before = await nats.store.head();
  const results = await Promise.all([pause(), pause()]);
  assert.deepEqual(results[0], results[1]);
  assert.equal(await nats.store.head(), before + 1);
  const saved = await rows();
  const recordCheck = expect(saved.at(-1)?.event);
  recordCheck.toMatchObject({ type: RoutineRecord.Paused,
    data: { affectedRun: RoutineExample.Occurrence, controlRevision: 2 } });
  let state: RoutineState | undefined;
  for (const row of saved) {
    state = foldRoutine(state, row.event);
  }
  assert.deepEqual(state?.activeRun, occupied.data);
  assert.equal(state?.executionAvailable, false);
  const changedRequests = [{ expectedPosition: 0 }, { expectedDefinitionRevision: 2 },
    { expectedScheduleRevision: 2 }, { expectedControlRevision: 2 }];
  assert.deepEqual(await pause(), results[0]);
  for (const change of changedRequests) {
    const refusal = expect(pause(ActorId.Alice, { ...input, ...change }));
    await refusal
      .rejects.toThrow('Routine pause conflict');
  }
  for (const member of [AccessRole.Admin, ActorId.Bob, 'outsider']) {
    for (const change of [{}, { expectedPosition: 0 }, { changeId: 'orders:unknown' }]) {
      const refusal = expect(pause(member, { ...input, ...change }));
      await refusal
        .rejects.toThrow('Routine pause refused');
    }
  }
  assert.equal(await nats.store.head(), before + 1);
}
it('saves one occupied pause and gives non-owners uniform refusals', occupiedPause);

async function removalRequest(memberId: string = ActorId.Alice, silo: string = RoutineExample.Silo)
{
  const removed = { ...event(`removed-${memberId}`, `member-${memberId}`, MemberRecord.Removed), silo };
  await nats.seed([removed]);
  const { changeId: _change, ...expected } = input;
  return { ...expected, occurrenceId: RoutineExample.Occurrence,
    cause: { eventId: removed.id, position: await nats.store.head(removed.subject) } };
}
async function accessPause(request: Parameters<typeof pauseRoutineAfterRemoval>[2])
{
  return pauseRoutineAfterRemoval(nats.store, RoutineExample.Silo, request);
}
async function savesRemovalPause(restored: boolean)
{
  await occupy();
  const request = await removalRequest();
  if (restored) {
    const joined = { ...joinedMember(ActorId.Alice), id: 'restored', commandId: 'restored' };
    await nats.seed([joined]);
  }
  await fga.pause();
  const before = await nats.store.head();
  const [result, concurrent] = await Promise.all([accessPause(request), accessPause(request)]);
  assert.deepEqual(concurrent, result);
  assert.deepEqual(await accessPause(request), result);
  assert.equal(await nats.store.head(), before + 1);
  const saved = await nats.store.readEvent(result.position);
  const recordCheck = expect(saved.event);
  recordCheck.toMatchObject({ type: RoutineRecord.Paused,
    principal: { kind: RoutineExample.System, id: 'opencrane-server' }, data: {
      actorId: 'opencrane-server', source: 'access', reason: RoutineExample.OwnerRemoved,
      affectedRun: RoutineExample.Occurrence, controlRevision: 2, cause: request.cause } });
  const proof = await readRootStopEvidence(nats.store, RoutineExample.RoutineStream, result.position);
  const recordCheck2 = expect(proof.routine);
  recordCheck2.toMatchObject({ status: RoutineExample.Paused, executionAvailable: false,
    activeRun: { occurrenceId: RoutineExample.Occurrence } });
}
it.each([false, true])(
  'saves one system pause despite unavailable IAM, membership restored: %s', savesRemovalPause);

async function recoversRemovalPause()
{
  await occupy();
  const request = await removalRequest();
  const append = nats.store.append.bind(nats.store);
  async function loseReply(change: AppendCommand): Promise<never>
  {
    await append(change);
    throw new Error('private-service-canary');
  }
  const appendSpy = vi.spyOn(nats.store, 'append');
  appendSpy.mockImplementationOnce(loseReply);
  const refusal = expect(accessPause(request));
  await refusal.rejects.toThrow(/^Routine access pause refused$/u);
  await waitForDuplicateWindow(nats);
  await nats.stop();
  await nats.restart();
  const before = await nats.store.head();
  const results = await Promise.all([accessPause(request), accessPause(request)]);
  assert.deepEqual(results[0], results[1]);
  assert.equal((await rows()).length, 3);
  assert.equal(await nats.store.head(), before);
}
it('recovers removal prohibition after a lost reply, deduplication expiry and restart',
  recoversRemovalPause, 30_000);

async function refusesRemovalCause(kind: string)
{
  await occupy();
  const memberId = kind === RefusalCase.ForeignMember ? ActorId.Bob : ActorId.Alice;
  const silo = kind === RefusalCase.ForeignSilo ? RoutineExample.Other : RoutineExample.Silo;
  if (kind === RefusalCase.OlderAdmission) {
    const joined = { ...joinedMember(ActorId.Alice), id: 'rejoined', commandId: 'rejoined' };
    await nats.seed([joined]);
  }
  let request: Parameters<typeof accessPause>[0] = await removalRequest(memberId, silo);
  if (kind === RefusalCase.Position)
    request.cause.position--;
  if (kind === RefusalCase.Id)
    request.cause.eventId = 'forged';
  if (kind === RoutineExample.Occurrence)
    request.occurrenceId = RoutineExample.Other;
  if (kind === RefusalCase.Owner || kind === RefusalCase.Revision) {
    const owner = kind === RefusalCase.Owner ? ActorId.Bob : ActorId.Alice;
    await nats.seed([routine(RoutineRecord.Reassigned, owner)]);
    request = { ...request, expectedPosition: await nats.store.head(RoutineExample.RoutineStream),
      expectedDefinitionRevision: 2, expectedControlRevision: 2 };
  }
  const before = await nats.store.head();
  const refusal = expect(accessPause(request));
  await refusal.rejects.toThrow(/^Routine access pause refused$/u);
  assert.equal(await nats.store.head(), before);
}
it.each([RefusalCase.ForeignMember, RefusalCase.ForeignSilo, RefusalCase.Position, RefusalCase.Id, RefusalCase.OlderAdmission,
  RoutineExample.Occurrence, 'owner', RefusalCase.Revision])('refuses removal with changed %s', refusesRemovalCause);

async function refusesUnavailableWithoutLoss()
{
  await occupy();
  await fga.pause();
  const { changeId: _change, ...expected } = input;
  const cause = { eventId: 'joined-alice', position: 1 };
  const before = await nats.store.head();
  const refusal = expect(accessPause({ ...expected, occurrenceId: RoutineExample.Occurrence, cause }));
  await refusal
    .rejects.toThrow(/^Routine access pause refused$/u);
  assert.equal(await nats.store.head(), before);
}
it('does not treat unavailable IAM as a recorded loss', refusesUnavailableWithoutLoss);

async function refusesForgedRemovalEvidence(kind: string)
{
  await occupy();
  const request = await removalRequest(kind === RefusalCase.Member ? ActorId.Bob : ActorId.Alice);
  if (kind === RefusalCase.Position)
    request.cause.position--;
  if (kind === RefusalCase.Id)
    request.cause.eventId = 'forged';
  const affectedRun = kind === RoutineExample.Occurrence ? RoutineExample.Other : RoutineExample.Occurrence;
  const saved = { ...event('forged-pause', RoutineExample.RoutineStream, RoutineRecord.Paused),
    source: 'opencrane-server', principal: { kind: RoutineExample.System, id: 'opencrane-server' },
    data: { version: 1, routineId: 'orders', definitionRevision: 1, scheduleRevision: 1,
      controlRevision: 2, source: 'access', actorId: 'opencrane-server',
      reason: RoutineExample.OwnerRemoved, affectedRun, next: null, cause: request.cause } };
  await nats.seed([saved]);
  const position = await nats.store.head(RoutineExample.RoutineStream);
  const refusal = expect(readRootStopEvidence(nats.store, RoutineExample.RoutineStream, position));
  await refusal
    .rejects.toThrow(/^Root stop evidence refused$/u);
}
it.each([RefusalCase.Member, RefusalCase.Position, RefusalCase.Id, RoutineExample.Occurrence])(
  'refuses saved access-pause evidence with forged %s', refusesForgedRemovalEvidence);

async function removalWriteWindow(expire: boolean)
{
  await occupy();
  const request = await removalRequest();
  const read = nats.store.readStream.bind(nats.store);
  const append = nats.store.append.bind(nats.store);
  const now = performance.now.bind(performance);
  let elapsed = 0;
  let loadedRoutine = false;
  function clock()
  {
    return now() + elapsed;
  }
  async function* delayedHistory(subject: string, from?: number, deadline?: number)
  {
    if (subject === RoutineExample.MemberStream)
      assert.equal(loadedRoutine, true);
    yield* read(subject, from, deadline);
    if (subject === RoutineExample.RoutineStream) {
      elapsed += 3000;
      loadedRoutine = true;
    }
  }
  async function publish(change: AppendCommand)
  {
    assert.ok(change.deadline! - clock() <= 2000);
    assert.ok(change.deadline! - clock() > 0);
    assert.equal(change.historyChecked, true);
    if (expire)
      elapsed += 2001;
    return append(change);
  }
  const nowSpy = vi.spyOn(performance, 'now');
  nowSpy.mockImplementation(clock);
  const readStreamSpy = vi.spyOn(nats.store, 'readStream');
  readStreamSpy.mockImplementation(delayedHistory);
  const appendSpy = vi.spyOn(nats.store, 'append');
  appendSpy.mockImplementationOnce(publish);
  if (expire) {
    const refusal = expect(accessPause(request));
    await refusal.rejects.toThrow(/^Routine access pause refused$/u);
  } else {
    const recordCheck = expect(await accessPause(request));
    recordCheck.toMatchObject({ status: RoutineExample.Confirmed });
  }
}
it.each([false, true])('loads history before the removal write limit, expired: %s',
  removalWriteWindow);
