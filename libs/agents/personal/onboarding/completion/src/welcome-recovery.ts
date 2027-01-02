/** @file Recover welcome answers whose completion jobs are missing or need another delivery. */
import { isDeepStrictEqual } from 'node:util';
import { OnboardingEventType } from '@opencrane/events-agents-onboarding/names';
import { HandlerQueue } from '@opencrane/events/handlers';
import { parseEventByType } from '@opencrane/events/parse';
import type { EventEnvelope } from '@opencrane/events-envelope/types';
import type { Handler } from '@opencrane/handlers/queue.types';
import type { HandlerRuntime } from '@opencrane/handlers-queue';
import { readEvents } from '@opencrane/projections/event-range';
import type { EventSource } from '@opencrane/projections/models/event-source';
import type { Query } from '@opencrane/projections/db';

// Bound both replay and queue work so recovery never holds an unbounded transaction.
const recoveryBatchSize = 256;

/** Skip recovery when the dispatcher has no welcome handler. */
function isWelcomeHandler(handler: HandlerRuntime['options']['handlers'][number])
{
  return handler.name === HandlerQueue.CompleteWelcome;
}

/** Keep only an answer that still needs a completion check. */
function updatePending(pending: Map<string, EventEnvelope>, event: EventEnvelope)
{
  if (event.type === OnboardingEventType.WelcomeAnswerRecorded) {
    if (!parseEventByType(event).success)
      throw new Error('Invalid saved welcome answer');
    pending.set(event.subject, event);
    return;
  }
  if (event.type === OnboardingEventType.WelcomeStarted ||
      event.type === OnboardingEventType.Completed ||
      event.type === OnboardingEventType.SurveyRestarted ||
      event.type === OnboardingEventType.SurveyStepSaved) {
    pending.delete(event.subject);
  }
}

/** Requeue missing work in bounded batches while respecting saved receipts. */
async function restorePending(runtime: HandlerRuntime, handler: Handler,
  pending: EventEnvelope[])
{
  let restored = 0;
  for (let start = 0; start < pending.length; start += recoveryBatchSize) {
    const batch = pending.slice(start, start + recoveryBatchSize);
    /** Check each job and its receipt in the same transaction that queues missing work. */
    async function restoreBatch(transaction: Query)
    {
      for (const answer of batch) {
        const jobs = await transaction.query<{ data: EventEnvelope }>(
          "SELECT data FROM pgboss.job WHERE name=$2 AND data->>'id'=$1 LIMIT 1",
          [answer.id, handler.name],
        );
        const savedJob = jobs.rows[0];
        // Compare the full job with the validated event. Parsing the job could discard extra fields.
        if (savedJob && !isDeepStrictEqual(savedJob.data, answer)) {
          throw new Error('Welcome recovery job differs from saved answer');
        }
        const receipts = await transaction.query(
          "SELECT 1 FROM handler_receipts WHERE handler=$2 AND event_id=$1",
          [answer.id, handler.name],
        );
        if (savedJob || receipts.rows.length)
          continue;
        await runtime.enqueue(handler, answer, transaction);
        restored++;
      }
    }
    await runtime.options.db.transaction(restoreBatch);
  }
  return restored;
}

/** Restore unfinished welcome delivery from saved events before starting queue workers. */
export async function recoverWelcomeCompletion(runtime: HandlerRuntime,
  source: EventSource): Promise<number>
{
  const handler = runtime.options.handlers.find(isWelcomeHandler);
  if (!handler)
    return 0;
  const pending = new Map<string, EventEnvelope>();
  const head = await source.head();
  for (let start = 1; start <= head; start += recoveryBatchSize) {
    const end = Math.min(start + recoveryBatchSize - 1, head);
    for await (const row of readEvents(source, start, end)) {
      if (row.event.silo !== runtime.options.silo) {
        throw new Error('Welcome recovery silo mismatch');
      }
      updatePending(pending, row.event);
    }
  }
  const answers = [...pending.values()];
  let restored = await restorePending(runtime, handler, answers);
  const failed = await runtime.options.db.query<{ id: string }>(
    "SELECT id FROM pgboss.job WHERE name=$1 AND state='failed'",
    [handler.name],
  );
  const retryOptions = { resetRetries: true };
  for (const job of failed.rows) {
    // Keep the original job so later events on its stream cannot pass it.
    await runtime.replay(handler.name, job.id, retryOptions);
    restored++;
  }
  return restored;
}
