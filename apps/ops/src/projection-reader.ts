import type { StoredEvent } from '@opencrane/event-store';
import { recoverJetStreamOperation, type JetStreamRecoveryOptions,
  type JetStreamRecoveryStatus } from '@opencrane/handlers';
import type { Logger } from '@opencrane/observability';
import { ProjectionRunner, readEvents, type Db, type EventSource, type Projection,
  type ProjectionInput } from '@opencrane/projections';
import { isEventInputUnavailable } from './event-input.ts';

/** Honour caller cancellation even if it arrives during backoff or a successful source read. */
async function recoverRead<Value>(read: () => Promise<Value>, options: JetStreamRecoveryOptions) {
  try {
    return await recoverJetStreamOperation(read, options);
  } finally {
    options.signal.throwIfAborted();
  }
}

/** Open a fresh finite read after an interruption, starting at the next event still needed. */
async function* readProjectionEvents(
  source: EventSource,
  fromSequence: number,
  toSequence: number,
  recovery: JetStreamRecoveryOptions,
): AsyncGenerator<StoredEvent> {
  let nextSequence = fromSequence;
  let events: AsyncGenerator<StoredEvent> | undefined;

  /** Leave the failed iterator closed so the next attempt can start at nextSequence. */
  async function nextEvent() {
    events ??= readEvents(source, nextSequence, toSequence, recovery.signal);
    try {
      return await events.next();
    } catch (error) {
      events = undefined;
      throw error;
    }
  }

  try {
    while (nextSequence <= toSequence) {
      const next = await recoverRead(nextEvent, recovery);
      if (next.done) {
        return;
      }
      nextSequence = next.value.sequence + 1;
      yield next.value;
    }
  } finally {
    await events?.return(undefined);
  }
}

/** Keep a live drain running through brief source failures while applying each batch once. */
export function createLiveProjectionRunner(
  db: Db, source: EventSource, logger: Logger, signal: AbortSignal,
): (projection: Projection) => Promise<void> {
  const runner = new ProjectionRunner(db, source, logger);

  /** Log when the shared retry policy gives up and the worker must stop. */
  function reportExhaustion({ operation, phase, attempts }: JetStreamRecoveryStatus) {
    if (phase === 'exhausted') {
      const fields = { operation, attempts };
      logger.error(fields, `${operation} recovery exhausted`);
    }
  }

  const recovery = { signal, logger, isUnavailable: isEventInputUnavailable,
    report: reportExhaustion };
  const headRecovery: JetStreamRecoveryOptions = { ...recovery, operation: 'Projection head read' };
  const eventsRecovery: JetStreamRecoveryOptions = { ...recovery, operation: 'Projection event read' };
  const head = source.head.bind(source);

  /** Capture the drain's upper position before applying or inspecting history. */
  function readHead() {
    return recoverRead(head, headRecovery);
  }

  /** Read the fixed range supplied by the runner and keep its consumer outside recovery. */
  function readHistory(fromSequence: number, toSequence: number) {
    return readProjectionEvents(source, fromSequence, toSequence, eventsRecovery);
  }

  const input: ProjectionInput = { head: readHead, read: readHistory };
  const options = { signal, input };

  /** Drain using the live input while leaving inspection, preparation and writes to the runner. */
  function run(projection: Projection) {
    return runner.run(projection, options);
  }
  return run;
}
