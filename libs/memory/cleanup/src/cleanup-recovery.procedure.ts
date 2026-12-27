/** @file Queue unfinished cleanup again when the worker starts. */
import { HandlerQueue } from '@opencrane/events/handlers';
import { memoryCleanupRecordedEventSchema } from '@opencrane/events-memory-records';
import type { EventEnvelope } from '@opencrane/events-envelope/types';
import { MemoryChangeEventType } from '@opencrane/events-memory-changes';
import type { HandlerRuntime } from '@opencrane/handlers-queue';
import type { Handler } from '@opencrane/handlers/queue.types';
import { readEvents } from '@opencrane/projections/event-range';
import type { EventSource } from '@opencrane/projections/models/event-source';
import type { Query } from '@opencrane/projections/db';

import { outcomes, parseChange, recordedFor } from './cleanup-changes.logic.ts';
import type { MemoryChange } from './models/cleanup.model.ts';

const recoveryBatchSize = 256;

const failedJob = 'failed';

/** Restore missing jobs separately from failed jobs that still have a queue id. */
async function restoreCleanupBatch(
  runtime: HandlerRuntime,
  handler: Handler,
  batch: MemoryChange[],
  completed: Set<string>,
): Promise<number>
{
  const failedOriginals: { event: MemoryChange; id: string }[] = [];
  let queued = 0;
  /** Check the original job and receipt together before adding a missing job. */
  async function enqueuePending(tx: Query)
  {
    for (const event of batch) {
      const existing = await tx.query<{ id: string; state: string }>(
        "SELECT id, state FROM pgboss.job " +
        "WHERE name=$1 AND data->>'id'=$2 LIMIT 1",
        [HandlerQueue.CleanupMemory, event.id],
      );
      const receipt = await tx.query(
        'SELECT 1 FROM handler_receipts WHERE handler=$1 AND event_id=$2',
        [HandlerQueue.CleanupMemory, event.id],
      );
      const original = existing.rows[0];
      if (original?.state === failedJob) {
        const retry = { event, id: original.id };
        failedOriginals.push(retry);
        continue;
      }
      if (receipt.rows.length || original || completed.has(event.id))
        continue;
      await runtime.enqueue(handler, event, tx);
      queued += 1;
    }
  }
  await runtime.options.db.transaction(enqueuePending);
  const retryOptions = { resetRetries: true };
  for (const original of failedOriginals) {
    // Report after the SQL transaction, so the event store can append one outcome.
    await runtime.reportFailedOriginal(handler, original.event, original.id);
    // Retry the original in place so later changes cannot pass it or stay blocked after repair.
    // Let the handler reuse a saved completion if the earlier attempt lost its queue commit.
    await runtime.replay(handler.name, original.id, retryOptions);
    queued += 1;
  }
  return queued;
}

/** Keep the receipt until a failed job can finish without deleting keys twice. */
function rememberCompletion(
  event: EventEnvelope,
  changes: Map<string, MemoryChange>,
  failedChanges: Set<string>,
  completed: Set<string>,
): void
{
  const result = memoryCleanupRecordedEventSchema.parse(event);
  const changeId = result.data.changeId;
  const original = changes.get(changeId);
  if (!original || !recordedFor(event, original, outcomes.completed))
    return;
  if (failedChanges.has(changeId)) {
    // Keep the saved completion until the failed queue commit has been retried.
    completed.add(changeId);
  } else {
    changes.delete(changeId);
  }
}

/** Restore missing jobs and retry failed cleanup before the dispatcher starts its workers. */
export async function recoverMemoryCleanup(
  runtime: HandlerRuntime,
  source: EventSource,
  checkpoint: number,
): Promise<number>
{
  /** Skip recovery when this dispatcher does not run Memory cleanup. */
  function isCleanup(candidate: typeof runtime.options.handlers[number])
  {
    return candidate.name === HandlerQueue.CleanupMemory;
  }
  const handler = runtime.options.handlers.find(isCleanup);
  if (!handler)
    return 0;
  const cleanupHandler = handler;
  const failedJobs = await runtime.options.db.query<{ event_id: string }>(
    "SELECT data->>'id' AS event_id FROM pgboss.job WHERE name=$1 AND state=$2",
    [HandlerQueue.CleanupMemory, failedJob],
  );
  const failedChanges = new Set<string>();
  for (const job of failedJobs.rows)
    failedChanges.add(job.event_id);
  const changes = new Map<string, MemoryChange>();
  const completed = new Set<string>();
  const head = await source.head();
  if (head < checkpoint)
    throw new Error('Cleanup recovery checkpoint exceeds history');
  for (let start = 1; start <= head; start += recoveryBatchSize) {
    const end = Math.min(start + recoveryBatchSize - 1, head);
    for await (const row of readEvents(source, start, end)) {
      const event = row.event;
      if (event.silo !== runtime.options.silo)
        throw new Error('Cleanup recovery silo mismatch');
      if (event.type === MemoryChangeEventType.Forgotten ||
          event.type === MemoryChangeEventType.Corrected) {
        const saved = parseChange(event);
        if (!('schemaVersion' in saved.data))
          continue;
        if (row.sequence <= checkpoint) {
          changes.set(event.id, saved);
        }
      }
      if (event.type === MemoryChangeEventType.CleanupRecorded) {
        rememberCompletion(event, changes, failedChanges, completed);
      }
    }
  }
  const saved = [...changes.values()];
  let queued = 0;
  for (let start = 0; start < saved.length; start += recoveryBatchSize) {
    const batch = saved.slice(start, start + recoveryBatchSize);
    queued += await restoreCleanupBatch(runtime, cleanupHandler, batch, completed);
  }
  return queued;
}
