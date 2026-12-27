/**
 * @file Read a fixed range of events and stop if one is missing.
 *
 * The runner and event handlers use this to replay history. A missing event or a silent source
 * causes an error, so a caller cannot mistake part of the history for all of it.
 */
import type { StoredEvent } from "@opencrane/event-store/contract";

import type {
  RecoverProjectionRead, EventSource, EventSubscription,
} from './models/event-source.model.ts';

/** Report a missing event consistently to replay and handler subscription upgrades. */
export const incompleteHistoryMessage = 'EVENTS stream is incomplete';

/** Wait at most one second for the next event, because the range already exists. */
const replayIdleMs = 1_000;

/** Report that the source went quiet before the range was complete. Callers may retry this. */
export class EventReadTimeoutError extends Error
{
  /** Let logs tell this failure apart from other read errors. */
  override readonly name = 'EventReadTimeoutError';

  /** Keep the reason for the timeout as the cause. */
  constructor(cause: Error)
  {
    super('EVENTS stream read timed out with an incomplete result', { cause });
  }
}

/** Interrupt a read that has waited too long for its next event. */
function readTimeout(signal: AbortSignal)
{
  return new Promise<never>(
    /** Turn the time limit into an error that the read can race against. */
    function rejectOnTimeout(_resolve, reject)
    {
    /** Fail the read when its time limit passes. */
    function expired()
    {
      try {
        signal.throwIfAborted();
      } catch (error) {
        const cause = error instanceof Error ? error : new Error('Read stopped waiting');
        reject(new EventReadTimeoutError(cause));
      }
    }
    signal.addEventListener('abort', expired, { once: true });
  });
}

/** Use the source's result even if recovery repeats, skips or catches an attempt. */
async function acquireRead<Value>(
  operation: 'head' | 'event', read: () => Promise<Value>, recover?: RecoverProjectionRead,
): Promise<Value> {
  if (!recover) return read();
  let current: Promise<Value> | undefined;
  let lastAttempt: Promise<Value> | undefined;
  let finished = false;

  /** Share a pending or successful acquisition and let recovery reopen a failed one. */
  async function attempt() {
    if (finished) throw new Error('Projection read recovery has finished');
    const pending = current ?? Promise.resolve().then(read);
    current = pending;
    lastAttempt = pending;
    try {
      await pending;
    } catch (error) {
      if (current === pending) current = undefined;
      throw error;
    }
  }

  try {
    await recover(operation, attempt);
  } finally {
    finished = true;
  }
  if (!lastAttempt) throw new Error('Projection read recovery did not attempt a read');
  return lastAttempt;
}

/** Give each subscription its own cancellation signal so it can close before a retry. */
function openSubscription(source: EventSource, fromSequence: number, signal?: AbortSignal) {
  const stop = new AbortController();
  const combined = signal ? AbortSignal.any([signal, stop.signal]) : stop.signal;
  try {
    const iterator = source.subscribe(fromSequence, combined)[Symbol.asyncIterator]();
    return { stop, iterator };
  } catch (error) {
    stop.abort();
    throw error;
  }
}

/** Cancel pending source work before waiting for the iterator to close. */
async function closeSubscription(subscription?: EventSubscription) {
  if (!subscription) return;
  subscription.stop.abort();
  await subscription.iterator.return?.();
}

/** Keep the original failure visible if the subscription also fails to close. */
async function closeFailedSubscription(subscription: EventSubscription | undefined, error: unknown) {
  try {
    await closeSubscription(subscription);
  } catch (closeError) {
    const failures = [error, closeError];
    const options = { cause: closeError };
    throw new AggregateError(failures, 'Event read and subscription cleanup failed', options);
  }
}

/** Read a fixed range and refuse any missing position regardless of the recovery policy. */
export async function* readEvents(
  source: EventSource,
  fromSequence: number,
  toSequence: number,
  signal?: AbortSignal,
  recover?: RecoverProjectionRead,
): AsyncGenerator<StoredEvent> {
  if (fromSequence > toSequence) return;
  let subscription: EventSubscription | undefined;
  let sequence = fromSequence - 1;

  /** Close an interrupted subscription before another attempt can request the same position. */
  async function nextEvent() {
    try {
      signal?.throwIfAborted();
      subscription ??= openSubscription(source, sequence + 1, signal);
      const timeout = AbortSignal.timeout(replayIdleMs);
      const next = await Promise.race([subscription.iterator.next(), readTimeout(timeout)]);
      signal?.throwIfAborted();
      return next;
    } catch (error) {
      const failed = subscription;
      subscription = undefined;
      await closeFailedSubscription(failed, error);
      throw error;
    }
  }

  try {
    while (sequence < toSequence) {
      const next = await acquireRead('event', nextEvent, recover);
      if (next.done || next.value.sequence !== sequence + 1) {
        throw new Error(incompleteHistoryMessage);
      }
      sequence = next.value.sequence;
      yield next.value;
    }
  } finally {
    await closeSubscription(subscription);
  }
}

/** Check the requested replay limit against the position the source can reach. */
export async function readProjectionHead(
  source: EventSource, toSequence?: number, signal?: AbortSignal, recover?: RecoverProjectionRead,
)
{
  /** Cancel a pending head read with its caller before recovery can try again. */
  function readHead()
  {
    return source.head(undefined, undefined, undefined, signal);
  }
  const sourceHead = await acquireRead('head', readHead, recover);
  const head = toSequence ?? sourceHead;
  if (!Number.isSafeInteger(head) || head < 0 || head > sourceHead) {
    throw new Error("Invalid replay head");
  }
  return head;
}
