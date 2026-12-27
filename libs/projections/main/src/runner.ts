/** @file Replay consecutive events and commit each projection's work with its checkpoint. */

import type { EventEnvelope } from "@opencrane/events-envelope/types";
import type { EventStore } from "@opencrane/event-store/jetstream";
import type { StoredEvent } from "@opencrane/event-store/contract";
import { runHandler } from '@opencrane/observability-handlers';
import type { Logger } from '@opencrane/observability/service-logger.types';
import type { Db, Query } from "./db.ts";

export interface Projection {
  name: string;
  create(db: Query): Promise<void>;
  drop(db: Query): Promise<void>;
  apply(db: Query, event: EventEnvelope, position: number): Promise<void>;
  /** Apply adjacent reply deltas together without changing their saved order or positions. */
  applyReplies?(db: Query, events: StoredEvent[]): Promise<void>;
  /** Read outside dependencies before opening the transaction; return only database work. */
  prepare?(event: EventEnvelope): Promise<Projection['apply']>;
  /** Record completion only after all events from position one have been applied. */
  completeRebuild?(db: Query): Promise<void>;
  /** Read metadata through a fixed position before any payload preparation. */
  inspectHistory?(events: AsyncIterable<StoredEvent>): Promise<void>;
}
export interface EventSource extends Pick<EventStore, 'head'> {
  subscribe(
    fromSequence: number,
    signal?: AbortSignal,
  ): AsyncIterable<StoredEvent>;
}

export type RecoverProjectionRead = (
  operation: 'head' | 'event', read: () => Promise<void>,
) => Promise<void>;

interface EventSubscription {
  stop: AbortController;
  iterator: AsyncIterator<StoredEvent, unknown>;
}

/** Report a missing event consistently to replay and handler subscription upgrades. */
export const incompleteHistoryMessage = 'EVENTS stream is incomplete';

const replayIdleMs = 1_000;

export class EventReadTimeoutError extends Error {
  constructor(cause: unknown) {
    super('EVENTS stream read timed out with an incomplete result', { cause });
    this.name = 'EventReadTimeoutError';
  }
}

/** Interrupt a read that has waited too long for its next event. */
function readTimeout(signal: AbortSignal) {
  return new Promise<never>(function rejectOnTimeout(_resolve, reject) {
    function expired() {
      reject(new EventReadTimeoutError(signal.reason));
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
async function readProjectionHead(
  source: EventSource, toSequence?: number, signal?: AbortSignal, recover?: RecoverProjectionRead,
) {
  /** Cancel a pending head read with its caller before recovery can try again. */
  function readHead() {
    return source.head(undefined, undefined, undefined, signal);
  }
  const sourceHead = await acquireRead('head', readHead, recover);
  const head = toSequence ?? sourceHead;
  if (!Number.isSafeInteger(head) || head < 0 || head > sourceHead) {
    throw new Error("Invalid replay head");
  }
  return head;
}

/** One active runner per projection. Handlers must only write through the supplied transaction. */
export class ProjectionRunner {
  private readonly db: Db;
  private readonly source: EventSource;
  private readonly logger: Logger;
  constructor(db: Db, source: EventSource, logger: Logger) {
    this.db = db;
    this.source = source;
    this.logger = logger;
  }

  async initialise(projection: Projection): Promise<void> {
    await this.db.transaction(async (tx) => {
      await tx.query(`CREATE TABLE IF NOT EXISTS projection_checkpoints (
        name TEXT PRIMARY KEY, sequence BIGINT NOT NULL CHECK (sequence >= 0))`);
      await tx.query(`CREATE TABLE IF NOT EXISTS projection_events (
        projection TEXT NOT NULL, event_id TEXT NOT NULL, PRIMARY KEY (projection, event_id))`);
      await tx.query(`CREATE TABLE IF NOT EXISTS projection_generations (
        name TEXT PRIMARY KEY, generation BIGINT NOT NULL CHECK (generation >= 0))`);
      await tx.query(
        "INSERT INTO projection_checkpoints VALUES ($1, 0) ON CONFLICT DO NOTHING",
        [projection.name],
      );
      await tx.query(
        "INSERT INTO projection_generations VALUES ($1, 0) ON CONFLICT DO NOTHING",
        [projection.name],
      );
      await projection.create(tx);
    });
  }

  async checkpoint(projection: Projection): Promise<number> {
    const result = await this.db.query<{ sequence: string | number }>(
      "SELECT sequence FROM projection_checkpoints WHERE name = $1",
      [projection.name],
    );
    if (!result.rows[0]) {
      throw new Error("Projection is not initialised");
    }
    return Number(result.rows[0].sequence);
  }

  private async apply(
    db: Db,
    projection: Projection,
    batch: StoredEvent[],
    attempt: number,
  ): Promise<number> {
    const stored = batch[batch.length - 1]!;
    const event = stored.event;
    async function handleEvent(): Promise<number> {
      const prepared: Projection['apply'][] = [];
      for (const entry of batch) {
        let applyEvent = projection.apply.bind(projection);
        if (projection.prepare) {
          applyEvent = await projection.prepare(entry.event);
        }
        prepared.push(applyEvent);
      }
      async function updateProjection(tx: Query): Promise<number> {
        if (batch.length === 1) {
          return applyPreparedEvent(tx, projection, stored, prepared[0]!);
        }
        return applyReplyBatch(tx, projection, batch, prepared);
      }
      return db.transaction(updateProjection);
    }
    const run = {
      handler: projection.name,
      eventId: event.id,
      eventType: event.type,
      stream: event.subject,
      attempt,
    };
    return runHandler(this.logger, run, handleEvent);
  }

  /** Drain to the captured position and leave failures in projection work visible to the caller. */
  async run(
    projection: Projection,
    {
      signal,
      attempt = 1,
      toSequence,
      recoverRead,
    }: {
      signal?: AbortSignal;
      attempt?: number;
      toSequence?: number;
      recoverRead?: RecoverProjectionRead;
    } = {},
  ): Promise<void> {
    let checkpoint = await this.checkpoint(projection);
    const startedFromBeginning = checkpoint === 0;
    const head = await readProjectionHead(this.source, toSequence, signal, recoverRead);
    if (checkpoint >= head) {
      if (startedFromBeginning) {
        await this.completeRebuild(projection);
      }
      return;
    }
    await projection.inspectHistory?.(readEvents(this.source, 1, head, signal, recoverRead));
    const events = readEvents(this.source, checkpoint + 1, head, signal, recoverRead);
    for await (const batch of replyBatches(events)) {
      signal?.throwIfAborted();
      const apply = this.apply.bind(this);
      async function applyBatch(db: Db) {
        return apply(db, projection, batch, attempt);
      }
      if (this.db.lock) {
        checkpoint = await this.db.lock(projection.name, applyBatch);
      } else {
        checkpoint = await applyBatch(this.db);
      }
      if (checkpoint >= head) {
        break;
      }
    }
    if (startedFromBeginning) {
      await this.completeRebuild(projection);
    }
  }

  private async completeRebuild(projection: Projection): Promise<void> {
    if (!projection.completeRebuild) {
      return;
    }
    const complete = projection.completeRebuild.bind(projection);
    async function recordCompletion(db: Db): Promise<void> {
      await db.transaction(complete);
    }
    if (this.db.lock) {
      await this.db.lock(projection.name, recordCompletion);
    } else {
      await recordCompletion(this.db);
    }
  }

  /** Stop readers and other runners first. Use a separate projection name/tables for an online rebuild. */
  async rebuild(projection: Projection): Promise<void> {
    const head = await this.source.head();
    if (!Number.isSafeInteger(head) || head < 0) {
      throw new Error("Invalid replay head");
    }
    await projection.inspectHistory?.(readEvents(this.source, 1, head));
    await this.checkPreparation(projection, head);
    async function resetTables(tx: Query): Promise<void> {
      await projection.drop(tx);
      await projection.create(tx);
      await tx.query(
        "UPDATE projection_generations SET generation = generation + 1 WHERE name = $1",
        [projection.name],
      );
      await tx.query("DELETE FROM projection_events WHERE projection = $1", [projection.name]);
      await tx.query("UPDATE projection_checkpoints SET sequence = 0 WHERE name = $1",
        [projection.name]);
    }
    await this.db.transaction(resetTables);
    await this.run(projection, { toSequence: head });
  }

  private async checkPreparation(projection: Projection, head: number): Promise<void> {
    if (!projection.prepare) {
      return;
    }
    const prepare = projection.prepare.bind(projection);
    // Check all keys before dropping tables. Discard each result to avoid keeping all memory text.
    for await (const stored of readEvents(this.source, 1, head)) {
      const event = stored.event;
      async function checkEvent(): Promise<void> {
        await prepare(event);
      }
      const run = { handler: projection.name, eventId: event.id, eventType: event.type,
        stream: event.subject, attempt: 1 };
      await runHandler(this.logger, run, checkEvent);
    }
  }
}

async function applyPreparedEvent(
  tx: Query, projection: Projection, stored: StoredEvent, applyEvent: Projection['apply'],
): Promise<number> {
  const checkpoint = await tx.query<{ sequence: string | number }>(
    "SELECT sequence FROM projection_checkpoints WHERE name = $1", [projection.name],
  );
  const sequence = Number(checkpoint.rows[0]?.sequence);
  if (!Number.isSafeInteger(sequence)) {
    throw new Error("Projection is not initialised");
  }
  if (stored.sequence <= sequence) {
    return sequence;
  }
  if (stored.sequence !== sequence + 1) {
    throw new Error("Event sequence gap");
  }
  const event = stored.event;
  const seen = await tx.query(
    "SELECT event_id FROM projection_events WHERE projection = $1 AND event_id = $2",
    [projection.name, event.id],
  );
  if (!seen.rows.length) {
    await applyEvent(tx, event, stored.sequence);
    await tx.query("INSERT INTO projection_events VALUES ($1, $2)", [projection.name, event.id]);
  }
  await tx.query("UPDATE projection_checkpoints SET sequence = $2 WHERE name = $1",
    [projection.name, stored.sequence]);
  return stored.sequence;
}

// Group only adjacent reply pieces. Never wait for an event beyond the captured history.
async function* replyBatches(events: AsyncIterable<StoredEvent>) {
  let batch: StoredEvent[] = [];
  let bytes = 0;
  for await (const stored of events) {
    const streamed = stored.event.type === 'agent.message_delta';
    const size = Buffer.byteLength(JSON.stringify(stored.event));
    if (batch.length && (!streamed || batch.length === 64 || bytes + size > 524_288)) {
      yield batch;
      batch = [];
      bytes = 0;
    }
    if (!streamed) {
      yield [stored];
      continue;
    }
    batch.push(stored);
    bytes += size;
  }
  if (batch.length) {
    yield batch;
  }
}

async function applyReplyBatch(tx: Query, projection: Projection,
  batch: StoredEvent[], apply: Projection['apply'][]): Promise<number> {
  const checkpoint = await tx.query<{ sequence: string | number }>(
    'SELECT sequence FROM projection_checkpoints WHERE name = $1', [projection.name]);
  let sequence = Number(checkpoint.rows[0]?.sequence);
  if (!Number.isSafeInteger(sequence)) {
    throw new Error('Projection is not initialised');
  }
  const ids = batch.map(eventId);
  const receipts = await tx.query<{ event_id: string }>(
    'SELECT event_id FROM projection_events WHERE projection = $1 AND event_id = ANY($2::text[])',
    [projection.name, ids]);
  const savedIds = receipts.rows.map(receiptId);
  const seen = new Set(savedIds);
  const added: string[] = [];
  const pending: StoredEvent[] = [];
  for (let index = 0; index < batch.length; index += 1) {
    const stored = batch[index]!;
    // Recheck under the lock: another runner may already have committed this group.
    if (stored.sequence <= sequence) {
      continue;
    }
    if (stored.sequence !== sequence + 1) {
      throw new Error('Event sequence gap');
    }
    if (!seen.has(stored.event.id)) {
      if (projection.applyReplies) {
        pending.push(stored);
      } else {
        const applyEvent = apply[index]!;
        await applyEvent(tx, stored.event, stored.sequence);
      }
      seen.add(stored.event.id);
      added.push(stored.event.id);
    }
    sequence = stored.sequence;
  }
  if (pending.length && projection.applyReplies) {
    await projection.applyReplies(tx, pending);
  }
  if (added.length) {
    await tx.query('INSERT INTO projection_events SELECT $1, unnest($2::text[])',
      [projection.name, added]);
  }
  await tx.query('UPDATE projection_checkpoints SET sequence = $2 WHERE name = $1',
    [projection.name, sequence]);
  return sequence;
}

function eventId(stored: StoredEvent): string {
  return stored.event.id;
}
function receiptId(row: { event_id: string }): string {
  return row.event_id;
}
