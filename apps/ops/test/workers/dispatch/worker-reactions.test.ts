/** @file Check nightly scheduling, connection cleanup and dispatcher shutdown together. */
import { expect, it, vi } from 'vitest';

import { until } from '@opencrane/authz/testing';
import { envelope } from '@opencrane/event-store/model-event';
import { history } from '@opencrane/event-store/event-history';
import { event as fixtureEvent } from '@opencrane/event-store/testing';
import type { EventPayload } from '@opencrane/events-definitions/types';
import { PrincipalKind } from '@opencrane/events-envelope';
import { connectionRevokedDataSchema } from '@opencrane/events-connections/profiles';
import { memoryProjection } from '@opencrane/projections/memory';
import { ProjectionRunner } from '@opencrane/projections/runner';
import { withConnectionStage } from '@opencrane/secrets/connection-stage-lock';

import {
  firstDate,
  metadataLag,
  nightlyBinding,
  oneSecond,
  personalScope,
  Review,
  savedBeforeScan,
  scopeId,
  written,
} from '../../memory/maintenance/inputs.ts';
import { MemoryActor, MemoryRecord } from '../../memory/records.ts';
import { reactionWorker } from '../reaction-worker.ts';
import { WorkerSignal } from '../worker-controls.ts';
import { ConnectionRecord } from './connections.ts';

const nightlyQueue = 'dream-nightly';
const waitingToRetry = 'retry';
const scanDrained = 'scan-drained';
const ownerRequest = connectionRevokedDataSchema.shape.reason.unwrap();
const personalAccount = 'personal' as const;
const bearerCreation = 'bearer_create';

/** Choose which worker must wait for the lock held by an unfinished credential change. */
const CleanupPath = {
  Scan: 'scan',
  Handler: 'handler',
} as const;

/** Pin the replies the worker receives from the credential store. */
const CustodyReply = {
  Listed: 'listed',
  Recovered: 'recovered',
  Deleted: 'deleted',
} as const;

function memoryEvent(subject: string, type: string, data: EventPayload, id: string, time: Date)
{
  const base = fixtureEvent(id, subject, type);
  return { ...base, silo: 'test', source: 'opencrane-server', time: time.toISOString(),
    data, commandId: id, principal: { kind: MemoryActor.Human, id: 'alice' } };
}

async function memoryFixture(forgotten = false)
{
  const setup = await reactionWorker();
  const subject = `scope-${scopeId}`;
  const binding = nightlyBinding();
  const time = new Date(savedBeforeScan);
  const bound = memoryEvent(subject, MemoryRecord.Bound, binding, 'bound', time);
  const fact = written();
  const savedFact = memoryEvent(subject, MemoryRecord.Written, fact, 'written', time);
  await setup.nats.seed([bound, savedFact]);
  if (forgotten) {
    const data = { schemaVersion: 1, scopeId, scopeKind: personalScope, ownerId: 'alice',
      memoryId: fact.memoryId, revision: 2, expectedRevision: 1 };
    const event = memoryEvent(subject, MemoryRecord.Forgotten, data, 'forgotten', time);
    await setup.nats.seed([event]);
  }
  function decrypt()
  {
    return null;
  }
  const custody = { decrypt };
  const projection = memoryProjection(custody);
  const runner = new ProjectionRunner(setup.content.db, setup.nats.reader, setup.logger);
  await runner.initialise(projection);
  await runner.run(projection);
  await setup.grantReads();
  async function project()
  {
    await runner.run(projection);
  }
  async function records()
  {
    const rows = await history(setup.nats.store, subject, 'test');
    const saved: EventPayload[] = [];
    for (const row of rows) {
      if (row.event.type === MemoryRecord.Reviewed) {
        saved.push(row.event.data);
      }
    }
    return saved;
  }
  return { ...setup, records, project };
}

async function wiredNightly(action: typeof Review[keyof typeof Review])
{
  const setup = await memoryFixture(action === Review.NoChanges);
  await setup.start();
  if (action === Review.Missed) {
    await setup.clock.setTime('2026-10-13T03:00:00Z');
  }
  const occurrence = new Date('2026-10-12T02:00:00Z');
  await setup.scan(occurrence);
  const first = await setup.records();
  const expectedRun = { action, date: firstDate, intendedAt: '2026-10-12T02:00:00.000Z' };
  const observed = expect(first);
  observed.toMatchObject([expectedRun]);
  await setup.project();
  await setup.scan(occurrence);
  await setup.stop();
  await setup.start();
  await setup.scan(occurrence);
  const unchanged = expect(await setup.records());
  unchanged.toEqual(first);
  const readonlyProjection = expect(setup.reader.db.query('DELETE FROM memory_maintenance_bindings'));
  await readonlyProjection
    .rejects.toThrow('permission denied');
  const jobs = await setup.storage.queue.query<{ tablename: string }>(
    "SELECT tablename FROM pg_tables WHERE schemaname='public' ORDER BY tablename");
  const scheduled = expect(jobs.rows);
  scheduled.toEqual([
    { tablename: 'handler_dispatcher' }, { tablename: 'handler_receipts' },
  ]);
  const tables = await setup.content.db.query<{ name: string | null }>(
    "SELECT to_regclass('handler_dispatcher') AS name");
  const projectionTables = expect(tables.rows);
  projectionTables.toEqual([{ name: null }]);
}
it.each([Review.Refused, Review.Missed, Review.NoChanges])(
  'uses content for the wired nightly callback and keeps %s across restart', wiredNightly);

async function unavailableCheckpoint(missing: boolean)
{
  const setup = await memoryFixture();
  if (missing) {
    await setup.content.db.query("DELETE FROM projection_checkpoints WHERE name='memory'");
  } else {
    await setup.content.db.query("UPDATE projection_checkpoints SET sequence=0 WHERE name='memory'");
  }
  await setup.start();
  const payload = { silo: 'test' };
  const scheduler = setup.boss();
  const id = await scheduler.send(nightlyQueue, payload);
  async function retrying()
  {
    await setup.clock.tick(oneSecond);
    const jobs = await scheduler.findJobs(nightlyQueue);
    return jobs[0]?.state === waitingToRetry;
  }
  await until(retrying);
  const jobs = await scheduler.findJobs(nightlyQueue);
  const retryReason = expect(jobs[0]?.output);
  retryReason.toMatchObject({ message: metadataLag });
  const noEarlySelection = expect(await setup.records());
  noEarlySelection.toEqual([]);
  // Simulate exhausted delivery without waiting through exponential queue delays.
  await setup.storage.queue.query(
    "UPDATE pgboss.job SET state='failed', retry_count=5 WHERE id=$1", [id]);
  await setup.stop();
  await setup.content.db.query(
    "INSERT INTO projection_checkpoints (name, sequence) VALUES ('memory', $1) " +
    'ON CONFLICT (name) DO UPDATE SET sequence=EXCLUDED.sequence', [await setup.nats.store.head()]);
  await setup.clock.setTime('2026-10-13T03:00:00Z');
  await setup.start();
  const boss = setup.boss();
  const deleteJob = boss.deleteJob.bind(boss);
  const inspected = Promise.withResolvers<void>();
  // Keep deletion behind the first queue read to reproduce a result arriving before cleanup.
  async function deleteAfterInspection(...args: Parameters<typeof boss.deleteJob>)
  {
    if (args[0] === nightlyQueue && args[1] === id) {
      await inspected.promise;
    }
    return deleteJob(...args);
  }
  const deletion = vi.spyOn(boss, 'deleteJob');
  deletion.mockImplementation(deleteAfterInspection);
  async function remainingTrigger()
  {
    const remaining = await setup.storage.queue.query<{ id: string }>(
      'SELECT id FROM pgboss.job WHERE id=$1', [id]);
    inspected.resolve();
    return remaining.rows;
  }
  async function triggerRemoved()
  {
    const remaining = await remainingTrigger();
    return remaining.length === 0;
  }
  try {
    await boss.send(nightlyQueue, payload);
    async function recovered()
    {
      await setup.clock.tick(oneSecond);
      return (await setup.records()).length === 1;
    }
    await until(recovered);
    await until(triggerRemoved);
    const missedNight = expect(await setup.records());
    missedNight.toMatchObject([{ action: Review.Missed, date: firstDate }]);
    const completed = expect(await remainingTrigger());
    completed.toEqual([]);
  } finally {
    inspected.resolve();
    deletion.mockRestore();
  }
}
it.each([true, false])('retains failed trigger recovery with missing checkpoint: %s',
  unavailableCheckpoint);

async function sharedProfileLock(path: typeof CleanupPath[keyof typeof CleanupPath])
{
  const setup = await reactionWorker();
  const stage = { siloId: 'test', userId: 'alice', serverId: 'server', connectionId: 'installed',
    profileId: 'profile', purpose: personalAccount, generation: 1,
    endpointDigest: 'a'.repeat(64), operationId: 'create', expectedSequence: 0,
    appendUntil: Date.now() - 60_000 };
  const identity = { reference: 'synthetic-reference', uid: 'original', resourceVersion: '1' };
  const subject = 'connection-alice-server-profile';
  const activation = { connectionId: stage.connectionId, ownerKind: personalAccount, purpose: personalAccount,
    generation: 1, uid: identity.uid, resourceVersion: identity.resourceVersion,
    endpointDigest: stage.endpointDigest, operationId: stage.operationId, changedBy: 'alice',
    expectedSequence: 0, appendUntil: stage.appendUntil, reason: bearerCreation };
  const data = { userId: 'alice', serverId: 'server', profile: 'profile',
    secretRef: `secret:${identity.reference}`, activation };
  const created = envelope('test', subject, ConnectionRecord.Created, data, 'create');
  created.principal = { kind: PrincipalKind.Human, id: 'alice' };
  await setup.nats.seed([created]);
  const position = await setup.nats.store.head(subject);
  const pending = { ...stage, generation: 2, operationId: 'pending', expectedSequence: position };
  const stages = [stage, pending];
  const recovered = { status: CustodyReply.Recovered, identity };
  const deleted = { status: CustodyReply.Deleted };
  setup.recover.mockResolvedValue(recovered);
  setup.remove.mockResolvedValue(deleted);
  const held = Promise.withResolvers<void>();
  const entered = Promise.withResolvers<void>();
  async function stageInFlight()
  {
    entered.resolve();
    await held.promise;
  }
  await setup.reader.db.query('SELECT 1');
  const staging = withConnectionStage(setup.reader.db, stage, stageInFlight);
  await Promise.race([entered.promise, staging]);
  try {
    const scanning = Promise.withResolvers<void>();
    async function listStages()
    {
      await scanning.promise;
      return { status: CustodyReply.Listed, complete: true, stages, continuation: undefined };
    }
    if (path === CleanupPath.Scan) {
      setup.candidates.mockImplementation(listStages);
    }
    await setup.start();
    scanning.resolve();
    if (path === CleanupPath.Handler) {
      const revoked = { userId: 'alice', serverId: 'server', profile: 'profile', revokedBy: 'alice',
        expectedSequence: position, reason: ownerRequest.value };
      const event = envelope('test', subject, ConnectionRecord.Revoked, revoked);
      event.principal = { kind: PrincipalKind.Human, id: 'alice' };
      await setup.nats.seed([event]);
      async function retrying()
      {
        const jobs = await setup.storage.queue.query<{ state: string }>(
          "SELECT state FROM pgboss.job WHERE name='cleanup-connection'");
        return jobs.rows[0]?.state === waitingToRetry || setup.recover.mock.calls.length > 0;
      }
      await until(retrying);
    } else {
      async function scanned()
      {
        const locks = await setup.content.db.query<{ count: number }>(
          "SELECT count(*)::int AS count FROM pg_locks WHERE locktype='advisory' " +
          'AND NOT granted AND database=(SELECT oid FROM pg_database WHERE datname=current_database())');
        return locks.rows[0]!.count > 0 || setup.recover.mock.calls.length > 0;
      }
      await until(scanned);
      await setup.stop();
    }
    const noRecovery = expect(setup.recover);
    noRecovery.not.toHaveBeenCalled();
    const noRemoval = expect(setup.remove);
    noRemoval.not.toHaveBeenCalled();
    const rows = await history(setup.nats.store, subject, 'test');
    const closures = rows.filter(isClosure);
    const noClosure = expect(closures);
    noClosure.toEqual([]);
  } finally {
    held.resolve();
    await staging;
  }
  if (path === CleanupPath.Handler) {
    async function removed()
    {
      await setup.clock.tick(oneSecond);
      return setup.remove.mock.calls.length === 1;
    }
    await until(removed);
    const removedCheck = expect(setup.remove);
    removedCheck.toHaveBeenCalledWith(stage, identity);
  }
}
function isClosure(row: Awaited<ReturnType<typeof history>>[number])
{
  return row.event.type === ConnectionRecord.Closed;
}
const cleanupPaths = Object.values(CleanupPath);
it.each(cleanupPaths)('shares the content staging lock with the wired %s', sharedProfileLock);

async function drainOnLoss()
{
  const setup = await memoryFixture();
  const held = Promise.withResolvers<void>();
  const entered = Promise.withResolvers<void>();
  async function candidates()
  {
    entered.resolve();
    await held.promise;
    setup.ordering.push(scanDrained);
    return { status: CustodyReply.Listed, complete: true, stages: [], continuation: undefined };
  }
  setup.candidates.mockImplementation(candidates);
  await setup.start();
  await entered.promise;
  const stopped = setup.loseContent();
  function stopping()
  {
    return process.exitCode === 1;
  }
  try {
    await until(stopping);
    const noRecords = expect(await setup.records());
    noRecords.toEqual([]);
    const contentOpen = expect(setup.ordering);
    contentOpen.not.toContain(WorkerSignal.ContentClose);
    const queueOpen = expect(setup.ordering);
    queueOpen.not.toContain(WorkerSignal.JobsClose);
  } finally {
    held.resolve();
    await stopped;
  }
  const exitCode = expect(process.exitCode);
  exitCode.toBe(1);
  const closeIndex = setup.ordering.indexOf(WorkerSignal.ContentClose);
  for (const event of [scanDrained, WorkerSignal.RuntimeStopped, WorkerSignal.WatcherStopped]) {
    const ordering = expect(setup.ordering.indexOf(event));
    ordering.toBeLessThan(closeIndex);
  }
}
it('drains affected work before closing both pools after content loss', drainOnLoss);
