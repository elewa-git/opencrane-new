/** @file Replay consecutive events and commit each projection's work with its checkpoint. */
import type { StoredEvent } from "@opencrane/event-store/contract";
import { runHandler } from '@opencrane/observability-handlers';
import type { Logger } from '@opencrane/observability/service-logger.types';

import type { Db, Query } from "./db.ts";
import type { EventSource, RecoverProjectionRead } from './models/event-source.model.ts';
import type { Projection } from './models/projection.model.ts';
import { applyPreparedEvent, applyReplyBatch, replyBatches } from './event-batches.infra.ts';
import { readProjectionHead, readEvents } from './event-range.infra.ts';

/** One active runner per projection. Handlers must only write through the supplied transaction. */
export class ProjectionRunner {
  /** Hold the tables and their saved positions. */
  private readonly db: Db;
  /** Supply the events to replay. */
  private readonly source: EventSource;
  /** Record how each event was handled. */
  private readonly logger: Logger;
  /** Connect the tables to their events. The caller owns both connections and closes them. */
  constructor(db: Db, source: EventSource, logger: Logger) {
    this.db = db;
    this.source = source;
    this.logger = logger;
  }

  /**
   * Create the position records and the tables. Call this before any other method. It is safe to
   * call on every start.
   */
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

  /** Return the last event applied. Throw when `initialise` has not run. */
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

  /**
   * Prepare a group of events before the transaction opens, then save them together. Return the new
   * position.
   */
  private async apply(
    db: Db,
    projection: Projection,
    batch: StoredEvent[],
    attempt: number,
  ): Promise<number> {
    const stored = batch[batch.length - 1]!;
    const event = stored.event;
    /** Keep slow preparation outside the transaction and record both in one log entry. */
    async function handleEvent(): Promise<number> {
      const prepared: Projection['apply'][] = [];
      for (const entry of batch) {
        let applyEvent = projection.apply.bind(projection);
        if (projection.prepare) {
          applyEvent = await projection.prepare(entry.event);
        }
        prepared.push(applyEvent);
      }
      /** Apply one event directly, or adjacent reply pieces as a group. */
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
      /** Apply the group through the database that holds the lock. */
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

  /** Let a projection record that it has seen the whole history from the first event. */
  private async completeRebuild(projection: Projection): Promise<void> {
    if (!projection.completeRebuild) {
      return;
    }
    const complete = projection.completeRebuild.bind(projection);
    /** Record completion in one transaction. */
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
    /**
     * Clear the tables, receipts and position together so that replay starts from the beginning.
     */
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

  /** Prepare every event first, so a missing key stops the rebuild before it drops any table. */
  private async checkPreparation(projection: Projection, head: number): Promise<void> {
    if (!projection.prepare) {
      return;
    }
    const prepare = projection.prepare.bind(projection);
    // Check all keys before dropping tables. Discard each result to avoid keeping all memory text.
    for await (const stored of readEvents(this.source, 1, head)) {
      const event = stored.event;
      /** Prepare the event and discard the result. */
      async function checkEvent(): Promise<void> {
        await prepare(event);
      }
      const run = { handler: projection.name, eventId: event.id, eventType: event.type,
        stream: event.subject, attempt: 1 };
      await runHandler(this.logger, run, checkEvent);
    }
  }
}
