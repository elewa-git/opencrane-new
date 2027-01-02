/**
 * @file Rebuild teams, their members and their access from the event log while people keep using
 * them.
 *
 * Operators run this when the tables may be wrong. It fills a second set of tables, then swaps the
 * rows and the saved position in one transaction.
 */
import type { Logger } from '@opencrane/observability/service-logger.types';
import type { Db, Query } from '@opencrane/projections/db';
import { groups, replayGroups } from './groups.ts';
import { ProjectionRunner } from '@opencrane/projections/runner';
import type { EventSource } from '@opencrane/projections/models/event-source';

/** List the tables that must always be replaced together. */
const tables = ['groups', 'group_members', 'group_access'];
/** Clear the temporary tables and progress left by this or an interrupted rebuild. */
async function removeReplay(tx: Query) {
  await replayGroups.drop(tx);
  await tx.query('DELETE FROM projection_events WHERE projection = $1', [replayGroups.name]);
  for (const table of ['projection_checkpoints', 'projection_generations']) {
    await tx.query(`DELETE FROM ${table} WHERE name = $1`, [replayGroups.name]);
  }
}
/** Sort each table by its key so that two copies can be compared. */
function orderColumns(table: string) {
  if (table === 'group_members') return 'silo, group_id, member_id';
  if (table === 'group_access') return 'silo, group_id, resource_type, resource_id, relation';
  return 'silo, group_id';
}
/** Read all three live or temporary tables. */
async function state(db: Query, suffix: string) {
  /** Read one table in its fixed order. */
  async function readTable(table: string) {
    const columns = orderColumns(table);
    const result = await db.query(`SELECT * FROM ${table}${suffix} ORDER BY ${columns}`);
    return result.rows;
  }
  const pendingTables = tables.map(readTable);
  return Promise.all(pendingTables);
}
/** Lock a live table together with its temporary copy. */
function tablePair(table: string) {
  return [table, `${table}_replay`];
}
/** Replace the live rows and move the position in the caller’s transaction. */
async function switchTables(tx: Query, head: number, unchanged: boolean) {
  await tx.query("SET LOCAL lock_timeout = '250ms'");
  const lockTables = tables.flatMap(tablePair);
  const lockList = lockTables.join(', ');
  await tx.query(`LOCK TABLE ${lockList} IN ACCESS EXCLUSIVE MODE`);
  const liveList = tables.join(', ');
  await tx.query(`TRUNCATE ${liveList}`);
  for (const table of tables) {
    await tx.query(`INSERT INTO ${table} SELECT * FROM ${table}_replay`);
  }
  await replayGroups.drop(tx);
  await tx.query('DELETE FROM projection_events WHERE projection = $1', [groups.name]);
  await tx.query('UPDATE projection_events SET projection = $1 WHERE projection = $2',
    [groups.name, replayGroups.name]);
  await tx.query('UPDATE projection_checkpoints SET sequence = $2 WHERE name = $1',
    [groups.name, head]);
  if (!unchanged) {
    await tx.query('UPDATE projection_generations SET generation = generation + 1 WHERE name = $1',
      [groups.name]);
  }
  for (const table of ['projection_checkpoints', 'projection_generations']) {
    await tx.query(`DELETE FROM ${table} WHERE name = $1`, [replayGroups.name]);
  }
}

/** Rebuild beside the live tables; the switch and checkpoint update must commit together. */
export async function rebuildGroupProjection(
  db: Db, source: EventSource, logger: Logger, { verify = false }: { verify?: boolean } = {},
) {
  if (!db.lock) throw new Error('Group rebuild requires projection locking');
  /** Compare at the live position, catch up with the log, then swap the tables. */
  async function rebuild(locked: Db) {
    const runner = new ProjectionRunner(locked, source, logger);
    await runner.initialise(groups);
    const checkpoint = await runner.checkpoint(groups);
    await locked.transaction(removeReplay);
    await runner.initialise(replayGroups);
    try {
      await runner.run(replayGroups, { toSequence: checkpoint });
      const liveState = await state(locked, '');
      const replayState = await state(locked, '_replay');
      const unchanged = JSON.stringify(liveState) === JSON.stringify(replayState);
      if (verify && !unchanged) throw new Error('Rebuilt groups differ from the live projection');
      const head = await source.head();
      await runner.run(replayGroups, { toSequence: head });
      /** Pass the caught-up position to the table switch. */
      function switchProjection(tx: Query) {
        return switchTables(tx, head, unchanged);
      }
      await locked.transaction(switchProjection);
      return { previousSequence: checkpoint, sequence: head, verified: verify, changed: !unchanged };
    } catch (error) {
      try {
        await locked.transaction(removeReplay);
      } catch (cleanupError) {
        throw new AggregateError([error, cleanupError], 'Group rebuild and cleanup failed',
          { cause: cleanupError });
      }
      throw error;
    }
  }
  return db.lock(groups.name, rebuild);
}
