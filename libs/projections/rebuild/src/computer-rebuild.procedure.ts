/**
 * @file Rebuild the list of Computers from the event log while people keep using it.
 *
 * Operators run this when the table may be wrong. It changes only saved rows and never starts or
 * stops a Computer.
 */
import type { Logger } from "@opencrane/observability/service-logger.types";
import type { Db, Query } from "@opencrane/projections/db";
import { computers, replayComputers, replayComputersTable } from '@opencrane/projections-computers';
import { ProjectionRunner } from "@opencrane/projections/runner";
import type { EventSource } from '@opencrane/projections/models/event-source';

import type { RebuildOptions } from './models/rebuild-options.model.ts';
import { rows } from './table-rows.infra.ts';

/** Clear the temporary table and progress left by this or an interrupted rebuild. */
async function removeComputerReplay(tx: Query): Promise<void>
{
  await replayComputers.drop(tx);
  await tx.query("DELETE FROM projection_events WHERE projection = $1", [replayComputers.name]);
  await tx.query("DELETE FROM projection_checkpoints WHERE name = $1", [replayComputers.name]);
  await tx.query("DELETE FROM projection_generations WHERE name = $1", [replayComputers.name]);
}

/** Rebuild the computer read model. Reactions and Kubernetes are not loaded here. */
export async function rebuildComputersProjection(
  db: Db, source: EventSource, logger: Logger, { verify = false }: RebuildOptions = {},
)
{
  if (!db.lock)
    throw new Error('Online computers rebuild requires projection locking');
  /** Hold the lock from the first read until the new rows are in place. */
  async function rebuildLocked(locked: Db)
  {
    const current = new ProjectionRunner(locked, source, logger);
    const rebuilt = new ProjectionRunner(locked, source, logger);
    await current.initialise(computers);
    const liveCheckpoint = await current.checkpoint(computers);
    await locked.transaction(removeComputerReplay);
    await rebuilt.initialise(replayComputers);
    try {
      await rebuilt.run(replayComputers, { toSequence: liveCheckpoint });
      const unchanged = JSON.stringify(await rows(locked, 'computers', 'silo, assistant_id'))
        === JSON.stringify(await rows(locked, replayComputersTable, 'silo, assistant_id'));
      if (verify && !unchanged)
        throw new Error('Rebuilt computers state differs from the live projection');
      const head = await source.head();
      await rebuilt.run(replayComputers, { toSequence: head });
      /** Replace the live rows, position and history of applied events together. */
      async function switchRows(tx: Query): Promise<void>
      {
        await tx.query('SET LOCAL lock_timeout = \'250ms\'');
        await tx.query(`LOCK TABLE computers, ${replayComputersTable} IN ACCESS EXCLUSIVE MODE`);
        await tx.query('TRUNCATE computers');
        await tx.query(`INSERT INTO computers SELECT * FROM ${replayComputersTable}`);
        await replayComputers.drop(tx);
        await tx.query('DELETE FROM projection_events WHERE projection = $1', [computers.name]);
        await tx.query('UPDATE projection_events SET projection = $1 WHERE projection = $2', [computers.name, replayComputers.name]);
        await tx.query('DELETE FROM projection_checkpoints WHERE name = $1', [computers.name]);
        await tx.query('UPDATE projection_checkpoints SET name = $1 WHERE name = $2', [computers.name, replayComputers.name]);
        await tx.query('DELETE FROM projection_generations WHERE name = $1', [replayComputers.name]);
        if (!unchanged)
          await tx.query('UPDATE projection_generations SET generation = generation + 1 WHERE name = $1', [computers.name]);
      }
      await locked.transaction(switchRows);
      return { previousSequence: liveCheckpoint, sequence: head, verified: verify, changed: !unchanged };
    } catch (error) {
      try {
        await locked.transaction(removeComputerReplay);
      } catch (cleanupError) {
        throw new AggregateError([error, cleanupError], 'Computers rebuild and cleanup failed',
          { cause: cleanupError });
      }
      throw error;
    }
  }
  return db.lock(computers.name, rebuildLocked);
}
