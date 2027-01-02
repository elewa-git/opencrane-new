/** @file Count subscription changes and queue historical jobs in restartable batches. */

import { setTimeout as delay } from 'node:timers/promises';

import {
  EventReadTimeoutError, incompleteHistoryMessage, readEvents,
} from '@opencrane/projections/event-range';
import type { EventSource } from '@opencrane/projections/models/event-source';
import type { Query } from '@opencrane/projections/db';
import type { EventEnvelope } from '@opencrane/events-envelope/types';
import type { SubscriptionChange } from '@opencrane/handlers-subscriptions/types';
import type { UpgradeScan, UpgradeSession } from './dispatcher.types.ts';
import type { HandlerRuntime } from '@opencrane/handlers-queue';

/** Ignore only PostgreSQL workers that cannot write new application data during an upgrade. */
const safeMaintenanceBackends = new Set([
  // Start vacuum workers without applying application changes.
  'autovacuum launcher',
  // Reclaim dead rows and update statistics without changing live application rows.
  'autovacuum worker',
  // Flush already changed buffers to disk without running application statements.
  'background writer',
  // Flush existing changes at checkpoints without creating application changes.
  'checkpointer',
  // Flush existing write-ahead log records without applying them to tables.
  'walwriter',
  // Copy completed write-ahead log files without applying them to tables.
  'archiver',
  // Start replication workers without applying their changes itself.
  'logical replication launcher',
]);

/** Refuse a competing database session before changing the saved subscriptions or job queue. */
export async function requireOnlySession(db: Query): Promise<void>
{
  const sessions = await db.query<UpgradeSession>(
    'SELECT backend_type FROM pg_stat_activity WHERE datname = current_database() ' +
    'AND pid <> pg_backend_pid()',
  );
  /** Treat a session we cannot identify as a possible writer. */
  function isBlockingSession(session: UpgradeSession)
  {
    return session.backend_type === null || !safeMaintenanceBackends.has(session.backend_type);
  }
  if (sessions.rows.some(isBlockingSession))
  {
    throw new Error('There are other database sessions connected to the handlers database; ' +
      'stop every worker, dispatcher and database client before upgrading');
  }
}

/** Bound the number of events held in memory before the next transaction. */
const chunkSize = 256;
/** Allow five retries after the first failed batch read. */
const historyRetryLimit = 5;
/** Start with a short pause and double it after each interruption. */
const initialRetryMs = 250;
/** Keep the last delay within the operator's four-second limit. */
const maximumRetryMs = 4_000;
/** Recognise timeout errors from the underlying event subscription. */
const timeoutName = 'TimeoutError';
/** Older readers report a timeout or a gap by message alone. */
const transientReadMessages = new Set([incompleteHistoryMessage, 'timeout', 'TIMEOUT']);

/** Only retry temporary event log interruptions within the current batch. */
function canRetryHistoryRead(error: Error): boolean
{
  return error instanceof EventReadTimeoutError ||
    error.name === timeoutName || transientReadMessages.has(error.message);
}

/** Re-read the whole batch on a timeout or gap. Reject a foreign event immediately. */
async function readChunk(
  source: EventSource,
  from: number,
  to: number,
  runtime: HandlerRuntime,
): Promise<EventEnvelope[]>
{
  for (let attempt = 0; ; attempt++)
  {
    const rows: EventEnvelope[] = [];
    try
    {
      for await (const row of readEvents(source, from, to))
      {
        if (row.event.silo !== runtime.options.silo)
        {
          throw new Error('Dispatcher silo mismatch in EVENTS history');
        }
        rows.push(row.event);
      }
      return rows;
    }
    catch (error)
    {
      if (!(error instanceof Error) || !canRetryHistoryRead(error) || attempt >= historyRetryLimit)
      {
        throw error;
      }
      const retryInMs = Math.min(initialRetryMs * 2 ** attempt, maximumRetryMs);
      const fields = { err: error, fromSequence: from, retryInMs };
      runtime.options.logger.warn(fields, 'History read timed out; retrying the same chunk');
      await delay(retryInMs);
    }
  }
}

/** Count both additions and removals. Only enqueue added events in a real upgrade. */
async function queueChunk(
  runtime: HandlerRuntime,
  events: EventEnvelope[],
  changes: SubscriptionChange[],
  tx?: Query,
  queuedBefore = 0,
): Promise<number>
{
  let queued = 0;
  for (const change of changes)
  {
    /** Pick work the old handler could not have received. */
    function matchesAdded(event: EventEnvelope)
    {
      return change.addedTypes.includes(event.type);
    }
    /** Include events whose handler is being removed in the operator's count. */
    function matchesChanged(event: EventEnvelope)
    {
      return matchesAdded(event) || change.removedTypes.includes(event.type);
    }
    const matching = events.filter(matchesAdded);
    const changedEvents = events.filter(matchesChanged);
    change.eventCount += changedEvents.length;
    if (!tx || !matching.length)
    {
      continue;
    }
    /** Resolve the handler in the current worker before queuing its first historical job. */
    function named(handler: typeof runtime.options.handlers[number])
    {
      return handler.name === change.handler;
    }
    const handler = runtime.options.handlers.find(named);
    if (!handler)
    {
      throw new Error('Backfill handler missing');
    }
    queued += await runtime.enqueueBatch(handler, matching, tx, queuedBefore + queued);
  }
  return queued;
}

/** Count a full preview or resume an interrupted upgrade from the last committed batch. */
export async function scanUpgrade(
  runtime: HandlerRuntime,
  source: EventSource,
  scan: UpgradeScan,
  dryRun: boolean,
): Promise<SubscriptionChange[]>
{
  const { changes, target, manifest, previous } = scan;
  const progress = dryRun ? undefined : scan.progress;
  let sequence = Number(progress?.sequence ?? 0);
  let queued = Number(progress?.jobs ?? 0);
  const counts = progress?.counts ?? changes;
  /** Count removals in a preview, but only queue work for new subscriptions. */
  function needsScan(change: SubscriptionChange)
  {
    return change.addedTypes.length > 0 || (dryRun && change.removedTypes.length > 0);
  }
  const needsHistory = counts.some(needsScan);
  if (!dryRun)
  {
    await runtime.options.db.query(`CREATE TABLE IF NOT EXISTS handler_upgrade (
      id INTEGER PRIMARY KEY CHECK (id = 1), manifest TEXT NOT NULL, previous TEXT NOT NULL,
      target BIGINT NOT NULL, sequence BIGINT NOT NULL, counts JSONB NOT NULL, jobs BIGINT NOT NULL,
      created_on TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp())`);
    await runtime.options.db.query(
      'INSERT INTO handler_upgrade (id, manifest, previous, target, sequence, counts, jobs) ' +
      'VALUES (1, $1, $2, $3, 0, $4, 0) ON CONFLICT DO NOTHING',
      [manifest, previous, target, JSON.stringify(counts)],
    );
  }
  if (!needsHistory)
  {
    const fields = { changes };
    let message = 'Only subscription order changed; no history scan is needed';
    if (changes.length)
    {
      message = 'Only subscriptions were removed; no history scan is needed';
    }
    runtime.options.logger.info(fields, message);
    return counts;
  }
  while (sequence < target)
  {
    if (!dryRun)
    {
      await requireOnlySession(runtime.options.db);
    }
    const end = Math.min(sequence + chunkSize, target);
    const events = await readChunk(source, sequence + 1, end, runtime);
    if (dryRun)
    {
      await queueChunk(runtime, events, counts);
    }
    else
    {
      /** Commit each batch and its cumulative counts together so a restart can resume it. */
      async function saveChunk(tx: Query)
      {
        const jobs = await queueChunk(runtime, events, counts, tx, queued);
        await tx.query('UPDATE handler_upgrade SET sequence = $1, counts = $2, jobs = $3 WHERE id = 1',
          [end, JSON.stringify(counts), queued + jobs]);
        return jobs;
      }
      queued += await runtime.options.db.transaction(saveChunk);
    }
    sequence = end;
    const fields = { eventsScanned: sequence, jobsQueued: queued, target };
    runtime.options.logger.info(fields, 'Handler upgrade scan progress');
  }
  return counts;
}
