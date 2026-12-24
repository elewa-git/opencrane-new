/** @file Check nightly Memory selection against the saved facts, queue and worker clock. */
import assert from 'node:assert/strict';
import { fork, type ChildProcess } from 'node:child_process';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { setTimeout as delay } from 'node:timers/promises';
import { PgBoss, TestClock } from 'pg-boss';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { event } from '@opencrane/event-store/testing';
import type { EventPayload } from '@opencrane/events-definitions/types';
import {
  memoryMaintenanceRecordedDataSchema,
  memoryWrittenDataSchema,
  memoryWrittenExample,
} from '@opencrane/events/memory';
import { scheduleNightly } from '@opencrane/handlers/queue';
import { clockDatabase, fixture, logger, until } from '@opencrane/handlers/testing';
import { memoryProjection, memoryScopeId, ProjectionRunner } from '@opencrane/projections';

import { scanNightlyMemory } from '../../../src/nightly-memory.ts';
import { MemoryActor, MemoryRecord } from '../records.ts';

const personalScope = memoryWrittenDataSchema.shape.scopeKind.enum.person;
const savedBeforeScan = '2026-10-12T01:00:00Z';
const firstDate = '2026-10-12';
const metadataLag = 'Nightly memory metadata is behind the event log';
const failedJob = 'failed';
const retryLimit = 5;
const oneSecond = 1_000;
const pollInterval = 25;
const scanTimeout = 20_000;

/** Keep the expected nightly actions independent of the worker that selects them. */
const Review = {
  /** The worker could not run a review for the selected records. */
  Refused: 'refused',
  /** The member has no changes to apply for these records. */
  NoChanges: 'no_changes',
  /** The scheduled review can no longer start. */
  Missed: 'missed',
  /** The worker recorded its input and is waiting for the result. */
  Prepared: 'prepared',
} as const;

/** Explain why a scheduled review did not run. */
const Reason = {
  /** The selected input did not qualify for a review. */
  Blocked: 'qualification_blocked',
  /** The scan started outside the review window. */
  Late: 'window_missed',
  /** An earlier review is still in progress. */
  Overlap: 'overlap',
} as const;

let services: Awaited<ReturnType<typeof fixture>>;
beforeEach(function enableMemory()
{
  vi.stubEnv('MEMORY_KEY_DIRECTORY', '/test-memory');
});

const scopeId = memoryScopeId('test', personalScope, 'alice');
const custody = { decrypt };
const projection = memoryProjection(custody);
function decrypt()
{
  return null;
}

async function close()
{
  vi.useRealTimers();
  vi.unstubAllEnvs();
  await services?.close();
}
afterEach(close);

it('finishes a night without dispatch when memory is off and never prepared',
  async function memoryOff()
  {
    vi.stubEnv('MEMORY_KEY_DIRECTORY', '');
    services = await fixture();
    const log = { info: vi.fn() };
    const occurrence = new Date('2026-10-12T02:00:00Z');
    const before = await services.nats.store.head();

    await scanNightlyMemory(services.db, services.nats.store, 'test', occurrence,
      undefined, log);

    const message = expect(log.info);
    message.toHaveBeenCalledExactlyOnceWith('Nightly memory is off');
    const lastPosition = expect(await services.nats.store.head());
    lastPosition.toBe(before);
  });

/** Read a saved result before checking it with the maintenance event schema. */
type MaintenanceRow = { data: EventPayload };

/** PostgreSQL returns the fact revision and event position as decimal text. */
type ProjectedFact = {
  silo: string;
  scope_id: string;
  memory_id: string;
  revision: string | null;
  position: string;
};

interface NightlyAppendOptions {
  type: string;
  data: EventPayload;
  time?: string;
}

async function appendNightlyEvent({ type, data,
  time = savedBeforeScan }: NightlyAppendOptions)
{
  const position = await services.nats.store.head();
  const eventName = type.replaceAll('.', '-');
  const id = `${eventName}-${position}`;
  const base = event(id, `scope-${scopeId}`, type);
  // Keep the worker's source, actor and time explicit in this fixture.
  const record = { ...base, silo: 'test', source: 'opencrane-server', time, data,
    commandId: id, principal: { kind: MemoryActor.Human, id: 'alice' } };
  const expectedSequence = await services.nats.store.head(record.subject);
  const command = { event: record, expectedSequence, historyChecked: true as const };
  const result = await services.nats.store.append(command);
  const appendStatus = expect(result.status);
  appendStatus.toBe('appended');
}

function written(memoryId = memoryWrittenExample.memoryId)
{
  const fields = ['test', scopeId, personalScope, 'alice', memoryId, 1];
  const hash = createHash('sha256');
  const encoded = JSON.stringify(fields);
  hash.update(encoded);
  const keyDigest = hash.digest('hex');
  return { ...memoryWrittenExample, scopeId, memoryId, keyId: `key:${keyDigest}` };
}

async function setup(dirty = true)
{
  services = await fixture();
  const binding = { scopeId, scopeKind: personalScope, ownerId: 'alice', memberId: 'alice',
    assistantId: 'assistant', payingGroupId: 'sales', enabled: true,
    acceptedCapCents: 100, revision: 1 };
  await appendNightlyEvent({
    type: MemoryRecord.Bound,
    data: binding,
  });
  if (dirty) {
    const fact = written();
    await appendNightlyEvent({
      type: MemoryRecord.Written,
      data: fact,
    });
  }
  const runner = new ProjectionRunner(services.db, services.nats.reader, logger);
  await runner.initialise(projection);
  await runner.run(projection);
}

async function records()
{
  const rows: EventPayload[] = [];
  for await (const row of services.nats.store.readStream(`scope-${scopeId}`)) {
    if (row.event.type === MemoryRecord.Reviewed) {
      rows.push(row.event.data);
    }
  }
  return rows;
}

async function waitForMemoryProjection(runner: ProjectionRunner, deadline: number)
{
  while (Date.now() < deadline) {
    const eventPosition = await services.nats.store.head();
    const checkpoint = await services.db.query<{ sequence: string }>(
      "SELECT sequence FROM projection_checkpoints WHERE name='memory'");
    if (Number(checkpoint.rows[0]?.sequence) >= eventPosition) {
      return;
    }
    await runner.run(projection);
    await delay(pollInterval);
  }
  throw new Error('Timed out waiting for memory projection to reach the event log');
}

async function scan(time: string)
{
  const runner = new ProjectionRunner(services.db, services.nats.reader, logger);
  const deadline = Date.now() + scanTimeout;
  const occurrence = new Date(time);
  function selectedTime()
  {
    return occurrence;
  }
  while (Date.now() < deadline) {
    await waitForMemoryProjection(runner, deadline);
    try {
      await scanNightlyMemory(services.db, services.nats.store, 'test', occurrence, selectedTime);
      return;
    } catch (error) {
      if (!(error instanceof Error) || error.message !== metadataLag) {
        throw error;
      }
    }
  }
  throw new Error('Timed out waiting for nightly memory metadata to catch up');
}

async function boundary()
{
  await setup();
  await scan('2026-10-12T01:59:59Z');
  const before = await records();
  const earlyHistory = expect(before);
  earlyHistory.toEqual([]);
  const firstScan = scan('2026-10-12T02:00:00Z');
  const secondScan = scan('2026-10-12T02:00:00Z');
  const scans = [firstScan, secondScan];
  await Promise.all(scans);
  const first = await records();
  const selected = expect(first);
  selected.toHaveLength(1);
  const expected = { action: Review.Refused, reason: Reason.Blocked,
    intendedAt: '2026-10-12T02:00:00.000Z', acceptedCapCents: 100 };
  const firstRecord = expect(first[0]);
  firstRecord.toMatchObject(expected);
  const firstNight = memoryMaintenanceRecordedDataSchema.parse(first[0]);
  const selectedScope = expect(firstNight.scopeKind);
  selectedScope.toBe('person');
  const publicFormat = expect(firstNight.publicReference);
  publicFormat.toMatch(/^[a-f0-9]{32}$/u);
  const publicIdentity = expect(firstNight.publicReference);
  publicIdentity.not.toBe(firstNight.nightId);
  const laterFact = written('later');
  await appendNightlyEvent({
    type: MemoryRecord.Written,
    data: laterFact,
  });
  await scan('2026-10-12T02:01:00Z');
  const duplicate = await records();
  const repeated = expect(duplicate);
  repeated.toEqual(first);
  await scan('2026-10-13T02:00:00Z');
  const nextNight = await records();
  const laterHistory = expect(nextNight);
  laterHistory.toHaveLength(2);
  const secondNight = memoryMaintenanceRecordedDataSchema.parse(nextNight[1]);
  const laterReference = expect(secondNight.publicReference);
  laterReference.not.toBe(firstNight.publicReference);
}
it('crosses the boundary once, keeps dirty inputs and ignores duplicate or changed delivery',
  boundary, 60_000);

async function publicReferenceForIdenticalNight()
{
  await setup();
  await scan('2026-10-12T02:00:00Z');
  const saved = await records();
  const run = memoryMaintenanceRecordedDataSchema.parse(saved[0]);
  return run.publicReference;
}

function referenceGuess(silo: string, owner: string, date: string)
{
  const fields = JSON.stringify([silo, owner, date]);
  const hash = createHash('sha256');
  hash.update(fields);
  return hash.digest('hex');
}

async function independentPublicReferences()
{
  const firstReference = await publicReferenceForIdenticalNight();
  await services.close();
  const secondReference = await publicReferenceForIdenticalNight();
  const date = firstDate;
  const silo = 'test';
  const memberId = 'alice';
  const predictableNightId = referenceGuess(silo, scopeId, date);
  const predictableOwnerId = referenceGuess(silo, memberId, date);
  const predictableReferences = [predictableNightId.slice(0, 32),
    predictableOwnerId.slice(0, 32), `${silo}:${memberId}:${date}`];

  const firstHistory = expect(predictableReferences);
  firstHistory.not.toContain(firstReference);
  const secondHistory = expect(predictableReferences);
  secondHistory.not.toContain(secondReference);
  const independentReference = expect(firstReference);
  independentReference.not.toBe(secondReference);
}
it('uses independent references for the same night across separate stores',
  independentPublicReferences, 60_000);

async function clean()
{
  await setup(false);
  await scan('2026-10-12T02:00:00Z');
  const saved = await records();
  const emptyRun = expect(saved);
  emptyRun.toEqual([]);
}
it('leaves a clean scope alone',
  clean, 30_000);
async function forgottenOnly()
{
  await setup();
  const dependent = { ...written('dependent'),
    dependsOn: [{ scopeId, memoryId: 'memory_1', revision: 1 }] };
  await appendNightlyEvent({
    type: MemoryRecord.Written,
    data: dependent,
  });
  const forgotten = { schemaVersion: 1, scopeId, scopeKind: personalScope, ownerId: 'alice',
    memoryId: 'memory_1', revision: 2, expectedRevision: 1 };
  await appendNightlyEvent({
    type: MemoryRecord.Forgotten,
    data: forgotten,
  });
  await scan('2026-10-12T02:00:00Z');
  const first = await records();
  const reviewed = expect(first);
  reviewed.toMatchObject([{ action: Review.NoChanges, reason: null, inputRefs: [] }]);
  await scan('2026-10-13T02:00:00Z');
  const unchanged = expect(await records());
  unchanged.toEqual(first);
}
it('reviews forgotten and dependent hidden facts once without dispatch', forgottenOnly, 30_000);

async function expiredDependency()
{
  await setup(false);
  const source = { ...written('source'), expiresAt: '2026-10-12T01:59:00.000Z' };
  const dependent = { ...written('dependent'), expiresAt: null,
    dependsOn: [{ scopeId, memoryId: 'source', revision: 1 }] };
  await appendNightlyEvent({
    type: MemoryRecord.Written,
    data: source,
  });
  const sourcePosition = await services.nats.store.head();
  await appendNightlyEvent({
    type: MemoryRecord.Written,
    data: dependent,
  });
  await scan('2026-10-12T02:10:00Z');
  const saved = await records();
  const nightCount = expect(saved);
  nightCount.toHaveLength(1);
  const run = memoryMaintenanceRecordedDataSchema.parse(saved[0]);
  const selectedInputs = expect(run.inputRefs);
  selectedInputs.toEqual([{ memoryId: 'source', revision: 1,
    expiresAt: '2026-10-12T01:59:00.000Z', position: sourcePosition }]);
  const action = expect(run.action);
  action.toBe(Review.Refused);
  const refusal = expect(run.reason);
  refusal.toBe(Reason.Blocked);
}
it('selects expired dependency metadata without the dependent fact', expiredDependency, 30_000);

async function dependencyExpiresAfterBoundary()
{
  await setup(false);
  const source = { ...written('source'), expiresAt: '2026-10-12T02:05:00.000Z' };
  const dependent = { ...written('dependent'), expiresAt: null,
    dependsOn: [{ scopeId, memoryId: 'source', revision: 1 }] };
  await appendNightlyEvent({
    type: MemoryRecord.Written,
    data: source,
  });
  const sourcePosition = await services.nats.store.head();
  await appendNightlyEvent({
    type: MemoryRecord.Written,
    data: dependent,
  });
  const dependentPosition = await services.nats.store.head();
  await scan('2026-10-12T02:10:00Z');
  const saved = await records();
  const accepted = expect(saved);
  accepted.toHaveLength(1);
  const run = memoryMaintenanceRecordedDataSchema.parse(saved[0]);
  const delayedSelection = expect(run.inputRefs);
  delayedSelection.toEqual([
    { memoryId: 'source', revision: 1,
      expiresAt: '2026-10-12T02:05:00.000Z', position: sourcePosition },
    { memoryId: 'dependent', revision: 1, expiresAt: null, position: dependentPosition },
  ]);
}
it('checks dependency expiry at the intended boundary despite delayed selection',
  dependencyExpiresAfterBoundary, 30_000);

async function repeatedExpiredPin()
{
  await setup(false);
  const original = { ...written('pinned'), pinned: true,
    expiresAt: '2026-10-12T01:59:00.000Z' };
  await appendNightlyEvent({
    type: MemoryRecord.Written,
    data: original,
  });
  const repeated = { ...original, expiresAt: null };
  await appendNightlyEvent({
    type: MemoryRecord.Written,
    data: repeated,
  });
  await scan('2026-10-12T02:00:00Z');
  const duplicate = expect(await records());
  duplicate.toEqual([]);
}
it('keeps a repeated expired pin out of nightly selection', repeatedExpiredPin, 30_000);

async function repeatedReviewedFact()
{
  await setup(false);
  const original = written('reviewed');
  await appendNightlyEvent({
    type: MemoryRecord.Written,
    data: original,
  });
  await scan('2026-10-12T02:00:00Z');
  const first = memoryMaintenanceRecordedDataSchema.parse((await records())[0]);
  const reviewed = { ...first, action: Review.NoChanges, reason: null,
    reviewedPosition: first.inputRefs[0]!.position };
  await appendNightlyEvent({
    type: MemoryRecord.Reviewed,
    data: reviewed,
  });
  const before = await records();
  await appendNightlyEvent({
    type: MemoryRecord.Written,
    data: original,
  });
  await scan('2026-10-13T02:00:00Z');
  const repeated = expect(await records());
  repeated.toEqual(before);
}
it('keeps an identical repeat clean after an exact nightly review', repeatedReviewedFact, 30_000);

async function boundedPrefix()
{
  await setup(false);
  for (let index = 0; index < 33; index++) {
    const number = String(index);
    const suffix = number.padStart(2, '0');
    const fact = written(`fact_${suffix}`);
    await appendNightlyEvent({
      type: MemoryRecord.Written,
      data: fact,
    });
  }
  await scan('2026-10-12T02:00:00Z');
  const first = memoryMaintenanceRecordedDataSchema.parse((await records())[0]);
  const refusal = expect(first);
  refusal.toMatchObject({ action: Review.Refused, reason: Reason.Blocked });
  const selectedInputs = expect(first.inputRefs);
  selectedInputs.toHaveLength(32);
  const reviewed = { ...first, action: Review.NoChanges, reason: null,
    reviewedPosition: first.inputRefs.at(-1)!.position };
  await appendNightlyEvent({
    type: MemoryRecord.Reviewed,
    data: reviewed,
  });
  await scan('2026-10-13T02:00:00Z');
  const saved = await records();
  const history = expect(saved);
  history.toHaveLength(3);
  const nextNight = expect(saved[2]);
  nextNight.toMatchObject({ inputRefs: [{ memoryId: 'fact_32' }] });
}
it('reviews only the saved prefix and carries omitted facts into the next night',
  boundedPrefix, 30_000);

async function replayNoChanges()
{
  await setup();
  await scan('2026-10-12T02:00:00Z');
  const first = memoryMaintenanceRecordedDataSchema.parse((await records())[0]);
  const reviewed = { ...first, action: Review.NoChanges, reason: null,
    reviewedPosition: first.inputRefs[0]!.position };
  await appendNightlyEvent({
    type: MemoryRecord.Reviewed,
    data: reviewed,
  });
  const runner = new ProjectionRunner(services.db, services.nats.reader, logger);
  await runner.run(projection);
  const sql = `SELECT data FROM memory_maintenance_runs WHERE scope_id=$1 ORDER BY position`;
  const before = await services.db.query<MaintenanceRow>(sql, [scopeId]);
  const fetch = vi.spyOn(globalThis, 'fetch');
  try {
    await runner.rebuild(projection);
    await runner.rebuild(projection);
    const network = expect(fetch);
    network.not.toHaveBeenCalled();
  } finally {
    fetch.mockRestore();
  }
  const after = await services.db.query<MaintenanceRow>(sql, [scopeId]);
  const rebuilt = expect(after.rows);
  rebuilt.toEqual(before.rows);
  const saved = memoryMaintenanceRecordedDataSchema.parse(after.rows[1]?.data);
  const result = expect(saved);
  result.toMatchObject({ action: Review.NoChanges, reviewedPosition: reviewed.reviewedPosition });
}
it('rebuilds reviewed records twice with unavailable decryption and no fetch',
  replayNoChanges, 30_000);
async function missed()
{
  await setup();
  await scan('2026-10-12T02:15:00Z');
  await scan('2026-10-15T11:00:00Z');
  const saved = await records();
  const missedCount = expect(saved);
  missedCount.toHaveLength(2);
  const expected = { action: Review.Missed, reason: Reason.Late,
    intendedAt: '2026-10-15T02:00:00.000Z' };
  assert.partialDeepStrictEqual(saved, [expected]);
  await scan('2026-10-16T02:00:00Z');
  const nextNight = await records();
  const nextCount = expect(nextNight);
  nextCount.toHaveLength(3);
}
it('records late and offline nights without catching up older nights',
  missed, 30_000);
async function overlap()
{
  await setup();
  await scan('2026-10-12T02:00:00Z');
  const [first] = await records();
  const recorded = memoryMaintenanceRecordedDataSchema.parse(first);
  const unresolved = { ...recorded, action: Review.Prepared, reason: null,
    rootId: 'a'.repeat(64), model: 'gpt-6-luna', providerId: 'primary' };
  await appendNightlyEvent({
    type: MemoryRecord.Reviewed,
    data: unresolved,
    time: '2026-10-12T02:01:00Z',
  });
  await scan('2026-10-13T02:00:00Z');
  const expected = { action: Review.Missed, reason: Reason.Overlap };
  const saved = await records();
  assert.partialDeepStrictEqual(saved, [expected]);
}
it('records overlap after preparation and retains the dirty backlog',
  overlap, 30_000);

async function overlapBeforePreparedResult()
{
  await setup();
  await scan('2026-10-12T02:00:00Z');
  const first = await records();
  const firstReview = expect(first);
  firstReview.toMatchObject([{ action: Review.Refused, reason: Reason.Blocked }]);
  await scan('2026-10-13T02:00:00Z');
  const saved = await records();
  const totalReviews = expect(saved);
  totalReviews.toHaveLength(2);
  const missedReview = expect(saved[1]);
  missedReview.toMatchObject({ action: Review.Missed, reason: Reason.Overlap });
}
it('holds the next night while a prepared result is missing',
  overlapBeforePreparedResult, 30_000);

type ExitStatus = [code: number | null, signal: NodeJS.Signals | null];

/** Wait for a scan to read the latest position before allowing either worker to continue. */
async function waitForPosition(child: ChildProcess): Promise<void>
{
  await once(child, 'message');
}

/** Keep the exit status and any signal even when the worker stopped unexpectedly. */
async function exitStatus(child: ChildProcess): Promise<ExitStatus>
{
  await once(child, 'exit');
  return [child.exitCode, child.signalCode];
}

async function processes()
{
  await setup();
  const children: ChildProcess[] = [];
  const ready: Promise<void>[] = [];
  const exited: Promise<ExitStatus>[] = [];
  for (let index = 0; index < 2; index++) {
    const natsEnvironment = services.nats.env();
    const env = { ...process.env, ...natsEnvironment,
      NIGHTLY_TEST_DATABASE: services.connectionString };
    const options = { env, execArgv: ['--experimental-strip-types'] };
    const child = fork('apps/ops/test/memory/maintenance/nightly-process.ts', [], options);
    children.push(child);
    const readyMessage = waitForPosition(child);
    ready.push(readyMessage);
    const exitMessage = exitStatus(child);
    exited.push(exitMessage);
  }
  try {
    await Promise.all(ready);
    for (const child of children) {
      child.send('go');
    }
    const results = await Promise.all(exited);
    const statuses = expect(results);
    statuses.toEqual([[0, null], [0, null]]);
    const first = await records();
    const scheduled = expect(first);
    scheduled.toHaveLength(1);
    await scan('2026-10-12T02:01:00Z');
    const duplicate = await records();
    const repeated = expect(duplicate);
    repeated.toHaveLength(1);
  } finally {
    for (const child of children) {
      if (child.exitCode === null) {
        child.kill('SIGKILL');
      }
    }
  }
}
it('two scheduler processes claim the same scope, date and input key once',
  processes, 30_000);

async function slowHistory()
{
  await setup();
  const timers: { toFake: ['Date'] } = { toFake: ['Date'] };
  vi.useFakeTimers(timers);
  vi.setSystemTime('2026-10-12T02:14:59Z');
  const store = services.nats.store;
  const originalReadStream = store.readStream.bind(store);
  async function* delayedHistory(subject: string, after?: number, deadline?: number)
  {
    yield* originalReadStream(subject, after, deadline);
    vi.setSystemTime('2026-10-12T02:15:05Z');
  }
  store.readStream = delayedHistory;
  const startedAt = new Date();
  await scanNightlyMemory(services.db, store, 'test', startedAt);
  store.readStream = originalReadStream;
  const saved = await records();
  const expected = {
    action: Review.Missed,
    reason: Reason.Late,
    intendedAt: '2026-10-12T02:00:00.000Z',
    selectedAt: '2026-10-12T02:15:05.000Z',
  };
  const checks = expect(saved);
  checks.toHaveLength(1);
  const actual = expect(saved[0]);
  actual.toMatchObject(expected);
}
it('records the actual selection time when history crosses the window end',
  slowHistory, 30_000);

async function exhaustedTrigger()
{
  await setup();
  const runner = new ProjectionRunner(services.db, services.nats.reader, logger);
  const before = await services.db.query<ProjectedFact>('SELECT * FROM memory_facts');
  // Leave the worker paused with a new event waiting before the night begins.
  const pausedFact = written('paused-fact');
  await appendNightlyEvent({
    type: MemoryRecord.Written,
    data: pausedFact,
  });
  const clock = new TestClock('2026-10-12T02:00:00Z');
  const adapter = clockDatabase(services.pool);
  const options = { db: adapter, clock, schedule: false };
  const boss = new PgBoss(options);
  function selectionTime()
  {
    const now = clock.now();
    return new Date(now);
  }
  async function scanTrigger(occurrence?: Date)
  {
    const selectedAt = selectionTime();
    const intendedAt = occurrence ?? selectedAt;
    await scanNightlyMemory(services.db, services.nats.store, 'test', intendedAt, selectionTime);
  }
  async function exhausted()
  {
    await clock.tick(oneSecond);
    const jobs = await boss.findJobs('dream-nightly');
    for (const job of jobs) {
      if (job.state === failedJob && job.retryCount === retryLimit) {
        return true;
      }
    }
    return false;
  }
  async function recovered()
  {
    await clock.tick(oneSecond);
    const saved = await records();
    for (const record of saved) {
      const parsed = memoryMaintenanceRecordedDataSchema.parse(record);
      if (parsed.date === firstDate && parsed.action === Review.Missed) {
        return true;
      }
    }
    return false;
  }
  try {
    await boss.start();
    await scheduleNightly(boss, 'test', scanTrigger);
    const payload = { silo: 'test' };
    await boss.send('dream-nightly', payload);
    await until(exhausted);
    const failed = await boss.findJobs('dream-nightly');
    const failedJobs = expect(failed);
    failedJobs.toHaveLength(1);
    const failureState = expect(failed[0]?.state);
    failureState.toBe('failed');
    const absent = await records();
    const beforeRecovery = expect(absent);
    beforeRecovery.toEqual([]);
    await clock.setTime('2026-10-12T03:00:00Z');
    await runner.run(projection);
    await clock.setTime('2026-10-13T02:00:00Z');
    await boss.send('dream-nightly', payload);
    await until(recovered, 5000);
    const saved = await records();
    const missedNight = {
      date: firstDate,
      action: Review.Missed,
      reason: Reason.Late,
      intendedAt: '2026-10-12T02:00:00.000Z',
    };
    assert.partialDeepStrictEqual(saved, [missedNight]);
    await runner.run(projection);
    const after = await services.db.query<ProjectedFact>('SELECT * FROM memory_facts');
    const factCount = expect(after.rows);
    factCount.toHaveLength(before.rows.length + 1);
    const originalFact = before.rows[0];
    const existingFacts = expect(after.rows);
    existingFacts.toContainEqual(originalFact);
  } finally {
    await boss.stop();
  }
}
it('recovers an exhausted trigger as a missed night and leaves its inputs dirty',
  exhaustedTrigger, 30_000);
