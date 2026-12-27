/** @file Check which saved occurrences a scan may claim or skip while the worker holds the lease. */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { foldRoutine } from '@opencrane/events-routines-state';
import type { EventEnvelope } from '@opencrane/events-envelope/types';
import { calculateRoutineOccurrence } from '@opencrane/events-routines-schedule';
import { natsFixture } from '@opencrane/nats-broker-fixture';
import { ProjectionRunner } from '@opencrane/projections/runner';
import { rebuildRoutineProjection } from '@opencrane/projections-routines/rebuild';
import { routines } from '@opencrane/projections-routines';
import { database } from '@opencrane/projections-database/testing';
import { createLogger } from '@opencrane/observability';
import { HandlerRuntime } from '@opencrane/handlers-queue';
import * as gateway from '@opencrane/models-gateway-runtime/gateway-process';
import * as tools from '@opencrane/tools-mcp-sender';
import * as broker from '../../../../../libs/tools/credentials/broker/src/credential-broker.ts';
import { routine } from '@opencrane/authz-fixture/routines';
import { SandboxClient } from '@opencrane/isolation-workloads-kubernetes';
import { withRoutineLeadership } from '../../../src/routines/dispatch/routine-leadership.ts';
import { scanRoutineCandidates } from '../../../src/routines/dispatch/routine-scan.ts';

let storage: Awaited<ReturnType<typeof database>>;
let nats: Awaited<ReturnType<typeof natsFixture>>;
let runner: ProjectionRunner;
let stop: AbortController;
let now: number;
let databaseUrl: string;
// Build the index and the saved events from the same daily schedule.
const scheduleDate = '2027-03-27';
const scheduleZone = 'UTC';
const scheduledTime = '09:00';
const scheduled = 'scheduled';
const active = 'active';
const systemPrincipal = 'system';
const editCase = 'edit';
const leadershipRefusal = 'Routine leadership unavailable';
const RoutineEvent = {
  Created: 'routine.created',
  Updated: 'routine.updated',
  Due: 'routine.due',
  Paused: 'routine.paused',
  Retired: 'routine.retired',
} as const;

const loggerOptions = { level: 'silent' };
const logger = createLogger('routine-scan-test', loggerOptions);
type Continuation = Awaited<ReturnType<typeof scanRoutineCandidates>>['continuation'];

async function setup()
{
  storage = await database('pg');
  const current = await storage.db.query<{ name: string }>('SELECT current_database() AS name');
  const address = new URL(process.env['PG_TEST_URL']!);
  address.pathname = `/${current.rows[0]!.name}`;
  databaseUrl = address.href;
  nats = await natsFixture();
  runner = new ProjectionRunner(storage.db, nats.reader, logger);
  await runner.initialise(routines);
  stop = new AbortController();
  now = Date.parse('2027-03-27T09:00:00.000Z');
}
async function cleanup()
{
  vi.restoreAllMocks();
  await nats?.close();
  await storage?.close();
}
beforeEach(setup);
afterEach(cleanup);
function clock()
{
  return now;
}
function creation(routineId: string, localDate = scheduleDate, zone = scheduleZone,
  localTime = scheduledTime)
{
  const original = routine(RoutineEvent.Created);
  const saved = foldRoutine(undefined, original).definition!;
  const schedule = { frequency: 'daily' as const, zone, localTime };
  const calculation = { silo: 'test', routineId, scheduleRevision: 1, schedule, localDate };
  const occurrence = calculateRoutineOccurrence(calculation);
  const effectiveAt = new Date(Date.parse(occurrence.checkAt) - 1).toISOString();
  let next: typeof saved.next = null;
  if (occurrence.status === scheduled) {
    next = { localDate, localTime, zone, at: occurrence.at,
      offsetMinutes: occurrence.offsetMinutes };
  }
  const definition = { ...saved.definition, schedule };
  const data = { ...saved, routineId, definition, status: active, effectiveAt, next };
  return { ...original, id: routineId, commandId: routineId,
    subject: `routine-${routineId}`, time: effectiveAt, data };
}
async function save(events: EventEnvelope[])
{
  await nats.seed(events);
  await runner.run(routines);
}
async function scan(continuation: Continuation = null)
{
  let result: Awaited<ReturnType<typeof scanRoutineCandidates>> | undefined;
  async function work(lease: Parameters<Parameters<typeof withRoutineLeadership>[1]>[0])
  {
    const worker = { ...lease, silo: 'test', now: clock, continuation };
    result = await scanRoutineCandidates(storage.db, nats.store, worker);
  }
  const options = { databaseUrl, silo: 'test', signal: stop.signal };
  await withRoutineLeadership(options, work);
  return result!;
}
/** Keep item names in the same order when the scan compares them as text. */
function itemNumber(index: number)
{
  const ordinal = String(index);
  return ordinal.padStart(2, '0');
}

async function pages()
{
  const events: EventEnvelope[] = [];
  for (let index = 0; index < 51; index += 1) {
    const event = creation(`item-${itemNumber(index)}`);
    events.push(event);
  }
  const foreign = { ...creation('foreign'), silo: 'other' };
  events.push(foreign);
  await save(events);
  const reads = vi.spyOn(nats.store, 'readStream');
  const first = await scan();
  expect(first.examined).toBe(50);
  expect(first.counts.eligible).toBe(50);
  expect(first.continuation?.afterRoutineId).toBe('item-49');
  // Move an earlier row's projection position without changing its place in the page.
  const edited = { ...creation('item-00'), id: 'edited', commandId: 'edited',
    type: RoutineEvent.Updated };
  await save([edited]);
  const second = await scan(first.continuation);
  expect(second.examined).toBe(1);
  expect(second.continuation).toBeNull();
  const subjects: string[] = [];
  for (const call of reads.mock.calls) {
    subjects.push(call[0]);
  }
  expect(new Set(subjects).size).toBe(51);
  expect(subjects).toHaveLength(51);
  expect(subjects).not.toContain('routine-foreign');
  const repeated = await scan(first.continuation);
  expect(repeated).toEqual(second);
  await storage.reopen();
  expect(await scan(first.continuation)).toEqual(second);
  now -= 1;
  await expect(scan(first.continuation)).rejects.toThrow(leadershipRefusal);
  now += 1;
  await rebuildRoutineProjection(storage.db, nats.reader, logger);
  await expect(scan(first.continuation)).rejects.toThrow(leadershipRefusal);
}
it('crosses 51 candidates once in indexed silo order despite updated positions and restart', pages);

async function includesConcurrentInsertion()
{
  const events: EventEnvelope[] = [];
  for (let index = 0; index < 51; index += 1) {
    const event = creation(`item-${itemNumber(index)}`);
    events.push(event);
  }
  await save(events);
  const reads = vi.spyOn(nats.store, 'readStream');
  const first = await scan();
  expect(first.examined).toBe(50);
  expect(first.continuation?.afterRoutineId).toBe('item-49');
  const inserted = creation('item-00-new');
  await save([inserted]);
  const second = await scan(first.continuation);
  expect(second.examined).toBe(2);
  expect(second.counts.eligible).toBe(2);
  expect(second.continuation).toBeNull();
  const subjects: string[] = [];
  for (const call of reads.mock.calls) {
    subjects.push(call[0]);
  }
  expect(subjects.slice(50)).toEqual(['routine-item-50', 'routine-item-00-new']);
  expect(subjects).toHaveLength(52);
  expect(new Set(subjects).size).toBe(52);
}
it('includes an earlier id inserted between pages without repeating inspected routines',
  includesConcurrentInsertion);

async function progressesWithSlowReads()
{
  const events: EventEnvelope[] = [];
  for (let index = 0; index < 51; index += 1) {
    const event = creation(`slow-${itemNumber(index)}`);
    events.push(event);
  }
  await save(events);
  let elapsed = performance.now();
  function monotonicClock()
  {
    return elapsed;
  }
  const timer = vi.spyOn(performance, 'now');
  timer.mockImplementation(monotonicClock);
  const original = nats.store.readStream.bind(nats.store);
  async function* slow(...args: Parameters<typeof original>)
  {
    yield* original(...args);
    elapsed += 250;
  }
  const reads = vi.spyOn(nats.store, 'readStream');
  reads.mockImplementation(slow);
  let continuation: Continuation = null;
  let examined = 0;
  let calls = 0;
  do {
    const started = elapsed;
    const result = await scan(continuation);
    expect(result.examined).toBeGreaterThan(0);
    expect(result.counts.eligible).toBe(result.examined);
    expect(elapsed - started).toBeLessThan(10_000);
    examined += result.examined;
    continuation = result.continuation;
    calls += 1;
    expect(calls).toBeLessThanOrEqual(3);
  } while (continuation);
  expect(calls).toBeGreaterThan(1);
  expect(examined).toBe(51);
  const subjects: string[] = [];
  for (const call of reads.mock.calls) {
    subjects.push(call[0]);
  }
  expect(subjects).toHaveLength(51);
  expect(new Set(subjects).size).toBe(51);
  expect(subjects[50]).toBe('routine-slow-50');
}
it('returns completed progress so repeated bounded calls finish despite slow history reads',
  progressesWithSlowReads);

async function refusesUnsafeReadAfterProgress()
{
  const first = creation('first');
  const second = creation('second');
  await save([first, second]);
  const original = nats.store.readStream.bind(nats.store);
  async function* missingSecond(...args: Parameters<typeof original>)
  {
    if (args[0] === first.subject) {
      yield* original(...args);
    }
  }
  const reads = vi.spyOn(nats.store, 'readStream');
  reads.mockImplementation(missingSecond);
  await expect(scan()).rejects.toThrow(leadershipRefusal);
  expect(reads).toHaveBeenCalledTimes(2);
}
it('refuses unsafe history even after completing an earlier candidate',
  refusesUnsafeReadAfterProgress);

async function requiresReplayForOlderRows()
{
  const first = creation('first');
  const second = creation('second');
  const edited = { ...first, id: 'edited', commandId: 'edited', type: RoutineEvent.Updated };
  await save([first, second, edited]);
  // Recreate the table shape used before original event positions were stored.
  await storage.db.query('ALTER TABLE routines DROP COLUMN IF EXISTS created_position');
  await runner.initialise(routines);
  await expect(scan()).rejects.toThrow(leadershipRefusal);
  await rebuildRoutineProjection(storage.db, nats.reader, logger);
  const reads = vi.spyOn(nats.store, 'readStream');
  expect((await scan()).examined).toBe(2);
  expect(reads.mock.calls[0]?.[0]).toBe('routine-first');
  expect(reads.mock.calls[1]?.[0]).toBe('routine-second');
}
it('refuses older rows until replay restores their original event order',
  requiresReplayForOlderRows);

async function refusesOldContinuation()
{
  const events: EventEnvelope[] = [];
  for (let index = 0; index < 51; index += 1) {
    const event = creation(`item-${itemNumber(index)}`);
    events.push(event);
  }
  await save(events);
  const first = await scan();
  expect(first.continuation).not.toBeNull();
  Reflect.deleteProperty(first.continuation!, 'afterCreatedPosition');
  await expect(scan(first.continuation)).rejects.toThrow(leadershipRefusal);
}
it('refuses an older continuation without the original event position', refusesOldContinuation);

const calendars = [
  ['Europe/Brussels', '02:30', '2027-03-28', '2027-03-28T01:00:00.000Z', 'gap'],
  ['Pacific/Apia', '00:00', '2011-12-30', '2011-12-30T10:00:00.000Z', 'gap'],
  ['Europe/Brussels', '02:30', '2026-10-25', '2026-10-25T00:31:00.000Z', 'eligible'],
  ['Europe/Brussels', '02:30', '2026-10-25', '2026-10-25T00:31:00.001Z', 'late'],
  ['UTC', '09:00', '2027-03-27', '2027-03-27T08:59:59.999Z', 'future'],
] as const;
async function calendar(zone: string, localTime: string, localDate: string,
  instant: string, category: string)
{
  const event = creation('calendar', localDate, zone, localTime);
  await save([event]);
  now = Date.parse(instant);
  const result = await scan();
  expect(result.counts).toHaveProperty(category, 1);
  expect(result.examined).toBe(1);
  expect(result.executionAvailable).toBe(false);
}
it.each(calendars)('observes %s %s %s at %s as %s without dispatch', calendar);

async function occupiedAndInactive()
{
  const created = creation('orders');
  const saved = foldRoutine(undefined, created).definition!;
  const data = { version: 1, routineId: 'orders', definitionRevision: 1,
    scheduleRevision: 1, controlRevision: 1, occurrenceId: 'occupied',
    conversationId: 'session', messageId: 'input', turnId: 'turn', rootId: 'root',
    source: scheduled, definition: saved.definition, slot: saved.next,
    firedAt: '2027-03-27T09:00:00.000Z', startBy: '2027-03-27T09:01:00.000Z' };
  const due: EventEnvelope = { ...created, id: 'due', commandId: 'due', type: RoutineEvent.Due, data,
    principal: { kind: systemPrincipal, id: 'opencrane-server' } };
  await save([created, due]);
  expect((await scan()).counts.occupied).toBe(1);
  const paused = routine(RoutineEvent.Paused);
  await save([paused]);
  expect((await scan()).counts.inactive).toBe(1);
  const retired = routine(RoutineEvent.Retired);
  await save([retired]);
  const legacy = { ...creation('legacy'), data: { routineId: 'legacy', assistantId: 'old',
    schedule: '* * * * *', createdBy: 'alice' } };
  await save([legacy]);
  const result = await scan();
  expect(result.examined).toBe(2);
  expect(result.counts.inactive).toBe(2);
  expect(result.counts.eligible).toBe(0);
}
it('includes occupied, paused, retired and legacy rows without treating them as work',
  occupiedAndInactive);

async function changedAfterSelection(kind: string)
{
  const event = creation('orders');
  await save([event]);
  const original = nats.store.readStream.bind(nats.store);
  async function* changed(...args: Parameters<typeof original>)
  {
    let change = routine(RoutineEvent.Paused);
    if (kind === editCase) {
      change = { ...creation('orders', '2027-03-28'), id: 'edit', commandId: 'edit',
        type: RoutineEvent.Updated };
    }
    await nats.seed([change]);
    yield* original(...args);
  }
  const reads = vi.spyOn(nats.store, 'readStream');
  reads.mockImplementationOnce(changed);
  const result = await scan();
  expect(result.counts.inactive + result.counts.future).toBe(1);
  expect(result.counts.eligible).toBe(0);
}
it.each(['pause', editCase])('reads a %s saved after selection instead of the projected definition',
  changedAfterSelection);

async function refusesLag()
{
  const event = creation('orders');
  await nats.seed([event]);
  await expect(scan()).rejects.toThrow(leadershipRefusal);
  await runner.run(routines);
  expect((await scan()).examined).toBe(1);
  await storage.db.query('DELETE FROM projection_checkpoints WHERE name = $1', ['routines']);
  await expect(scan()).rejects.toThrow(leadershipRefusal);
}
it('refuses projection lag and a missing checkpoint instead of claiming an empty page', refusesLag);

async function refusesMissingHistory()
{
  const event = creation('orders');
  await save([event]);
  async function* missing()
  {
    await Promise.resolve();
    yield* [];
  }
  const reads = vi.spyOn(nats.store, 'readStream');
  reads.mockImplementationOnce(missing);
  await expect(scan()).rejects.toThrow(leadershipRefusal);
}
it('refuses a selected row whose exact history is unavailable', refusesMissingHistory);

async function cancellation()
{
  const first = creation('first');
  const second = creation('second');
  await save([first, second]);
  const entered = Promise.withResolvers<void>();
  const resume = Promise.withResolvers<void>();
  const original = nats.store.readStream.bind(nats.store);
  async function* held(...args: Parameters<typeof original>)
  {
    entered.resolve();
    await resume.promise;
    yield* original(...args);
  }
  const reads = vi.spyOn(nats.store, 'readStream');
  reads.mockImplementationOnce(held);
  const pending = scan();
  const pendingCheck = expect(pending);
  const rejected = pendingCheck.rejects.toThrow(leadershipRefusal);
  await entered.promise;
  stop.abort();
  let settled = false;
  function finished()
  {
    settled = true;
  }
  void pending.then(finished, finished);
  await new Promise(setImmediate);
  expect(settled).toBe(false);
  resume.resolve();
  await rejected;
  expect(reads).toHaveBeenCalledTimes(1);
}
it('stops before another candidate and awaits the current history read on shutdown', cancellation);

async function backwardsTime()
{
  const event = creation('orders');
  await save([event]);
  const original = nats.store.readStream.bind(nats.store);
  async function* backwards(...args: Parameters<typeof original>)
  {
    now -= 1;
    yield* original(...args);
  }
  const reads = vi.spyOn(nats.store, 'readStream');
  reads.mockImplementationOnce(backwards);
  await expect(scan()).rejects.toThrow(leadershipRefusal);
}
it('refuses a clock moving backwards while history is read', backwardsTime);

function forbidden(): never
{
  throw new Error('Forbidden effect');
}
async function noEffects()
{
  const event = creation('orders');
  await save([event]);
  const append = vi.spyOn(nats.store, 'append');
  const wake = vi.spyOn(SandboxClient.prototype, 'mode');
  const credentials = vi.spyOn(SandboxClient.prototype, 'credentials');
  const jobs = vi.spyOn(HandlerRuntime.prototype, 'start');
  const network = vi.spyOn(globalThis, 'fetch');
  const model = vi.spyOn(gateway, 'prepareGateway');
  const tool = vi.spyOn(tools, 'mcpDispatch');
  const credential = vi.spyOn(broker, 'credentialBroker');
  const effects = [append, wake, credentials, jobs, network, model, tool, credential];
  for (const effect of effects) {
    effect.mockImplementation(forbidden);
  }
  const before = await nats.store.head();
  expect((await scan()).counts.eligible).toBe(1);
  const options = { verify: true };
  await rebuildRoutineProjection(storage.db, nats.reader, logger, options);
  expect((await scan()).counts.eligible).toBe(1);
  expect(await nats.store.head()).toBe(before);
  for (const effect of effects) {
    expect(effect).not.toHaveBeenCalled();
  }
}
it('scans and replays without session, input, root, sender, wake, credential or network effects',
  noEffects);
