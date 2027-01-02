/** @file Replace the routine tables from saved events in one transaction. */
import { isDeepStrictEqual } from 'node:util';
import type { z } from 'zod';
import type { Logger } from '@opencrane/observability/service-logger.types';
import type { Db, Query } from '@opencrane/projections/db';
import { ProjectionRunner } from '@opencrane/projections/runner';
import type { EventSource } from '@opencrane/projections/models/event-source';
import { routines } from './routines.ts';

/** Hold one row of either table with whatever columns it has. */
type SavedRow = Record<string, z.core.util.JSONType | Date>;

/** Read both tables in a fixed order so two copies can be compared. */
async function rows(db: Query)
{
  const current = await db.query<SavedRow>('SELECT * FROM routines ORDER BY silo, routine_id');
  const occurrences = await db.query<SavedRow>(
    'SELECT * FROM routine_occurrences ORDER BY silo, routine_id, occurrence_id');
  return { current: current.rows, occurrences: occurrences.rows };
}

/** Keep readers and workers stopped until the entire rebuild has committed. */
export async function rebuildRoutineProjection(db: Db, source: EventSource,
  logger: Logger, { verify = false } = {})
{
  if (!db.lock)
    throw new Error('Routine rebuild requires projection locking');
  /** Hold the projection lock from the first read to the commit. */
  async function rebuild(locked: Db)
  {
    const live = new ProjectionRunner(locked, source, logger);
    await live.initialise(routines);
    const checkpoint = await live.checkpoint(routines);
    const head = await source.head();
    /** Rebuild to the saved checkpoint, compare, then catch up. */
    async function replace(tx: Query)
    {
      const before = await rows(tx);
      // Reuse the runner inside this one transaction, so interruption also restores receipts.
      const transactionDb: Db = { query: tx.query.bind(tx),
        /** Keep nested work inside the transaction that is already open. */
        transaction: work => work(tx) };
      const priorSource = {
        /** Stop the first replay at the position the live table had reached. */
        head: () => Promise.resolve(checkpoint),
        subscribe: source.subscribe.bind(source) };
      const runner = new ProjectionRunner(transactionDb, priorSource, logger);
      await runner.rebuild(routines);
      const rebuilt = await rows(tx);
      const changed = !isDeepStrictEqual(before, rebuilt);
      if (verify && changed)
        throw new Error('Rebuilt routines differ from the live projection');
      const catchUp = new ProjectionRunner(transactionDb, source, logger);
      const options = { toSequence: head };
      await catchUp.run(routines, options);
      return { previousSequence: checkpoint, sequence: head, verified: verify, changed };
    }
    return locked.transaction(replace);
  }
  return db.lock(routines.name, rebuild);
}
