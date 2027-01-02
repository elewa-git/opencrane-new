/**
 * @file Rebuild the member list from the event log while people keep using it.
 *
 * Operators run this when the tables may be wrong. It fills a second set of tables, then swaps the
 * rows and the saved position in one transaction.
 */
import type { Logger } from "@opencrane/observability/service-logger.types";
import { setTimeout as delay } from "node:timers/promises";
import { lockTimedOut, type Db, type Query } from "@opencrane/projections/db";
import { members, replayMembers, replayMemberTables } from "@opencrane/projections-people-members";
import { ProjectionRunner } from "@opencrane/projections/runner";
import type { EventSource } from '@opencrane/projections/models/event-source';

import type { RebuildOptions } from './models/rebuild-options.model.ts';
import { tableText } from './table-rows.infra.ts';

/** Clear the temporary tables and progress left by this or an interrupted rebuild. */
async function removeReplay(tx: Query): Promise<void>
{
  await replayMembers.drop(tx);
  await tx.query("DELETE FROM projection_events WHERE projection = $1", [
    replayMembers.name,
  ]);
  await tx.query("DELETE FROM projection_checkpoints WHERE name = $1", [
    replayMembers.name,
  ]);
  await tx.query("DELETE FROM projection_generations WHERE name = $1", [
    replayMembers.name,
  ]);
}

/** Say whether the rebuilt tables match the live ones. */
async function sameState(db: Query): Promise<boolean>
{
  const comparisons = await Promise.all([
    Promise.all([
      tableText(db, "members", "silo, member_id"),
      tableText(db, replayMemberTables.members, "silo, member_id"),
    ]),
    Promise.all([
      tableText(db, "member_identities", "silo, member_id"),
      tableText(db, replayMemberTables.identities, "silo, member_id"),
    ]),
    Promise.all([
      tableText(db, "member_changes", "silo, position"),
      tableText(db, replayMemberTables.changes, "silo, position"),
    ]),
  ]);
  comparisons.push(await Promise.all([
    tableText(db, 'silo_ownership', 'silo'),
    tableText(db, replayMemberTables.ownership, 'silo'),
  ]));
  comparisons.push(await Promise.all([
    tableText(db, 'inventory_inputs', 'silo, subject, link_kind, link_id'),
    tableText(db, replayMemberTables.inventory, 'silo, subject, link_kind, link_id'),
  ]));
  for (const [current, rebuilt] of comparisons)
  {
    if (current !== rebuilt)
      return false;
  }
  return true;
}

/** Replace the live rows and position together. Try three times when readers hold the tables. */
async function switchTables(db: Db, changed: boolean): Promise<void>
{
  /** Replace the live rows, position and history of applied events together. */
  async function switchRows(tx: Query): Promise<void>
  {
    await tx.query("SET LOCAL lock_timeout = '250ms'");
    // Identity readers take these live tables in this order.
    await tx.query(`LOCK TABLE member_identities, members, member_changes,
      silo_ownership, inventory_inputs, inventory_inputs_backfill,
      ${replayMemberTables.identities}, ${replayMemberTables.members}, ${replayMemberTables.changes},
      ${replayMemberTables.ownership}, ${replayMemberTables.inventory},
      ${replayMemberTables.inventory}_backfill
      IN ACCESS EXCLUSIVE MODE`);
    // Keep the live table objects so their owners and grants do not change.
    await tx.query(`TRUNCATE member_identities, members, member_changes,
      silo_ownership, inventory_inputs, inventory_inputs_backfill`);
    await tx.query(`INSERT INTO members SELECT * FROM ${replayMemberTables.members}`);
    await tx.query(`INSERT INTO member_identities SELECT * FROM ${replayMemberTables.identities}`);
    await tx.query(`INSERT INTO member_changes SELECT * FROM ${replayMemberTables.changes}`);
    await tx.query(`INSERT INTO silo_ownership SELECT * FROM ${replayMemberTables.ownership}`);
    await tx.query(`INSERT INTO inventory_inputs SELECT * FROM ${replayMemberTables.inventory}`);
    await tx.query(`INSERT INTO inventory_inputs_backfill
      SELECT * FROM ${replayMemberTables.inventory}_backfill`);
    await replayMembers.drop(tx);
    await tx.query("DELETE FROM projection_events WHERE projection = $1", [members.name]);
    await tx.query("UPDATE projection_events SET projection = $1 WHERE projection = $2", [members.name, replayMembers.name]);
    await tx.query("DELETE FROM projection_checkpoints WHERE name = $1", [members.name]);
    await tx.query("UPDATE projection_checkpoints SET name = $1 WHERE name = $2", [members.name, replayMembers.name]);
    await tx.query("DELETE FROM projection_generations WHERE name = $1", [replayMembers.name]);
    if (changed) {
      await tx.query("UPDATE projection_generations SET generation = generation + 1 WHERE name = $1", [members.name]);
    }
    await tx.query("SELECT pg_notify('members_changed', '')");
  }
  for (let attempt = 1; ; attempt++) {
    try {
      await db.transaction(switchRows);
      return;
    } catch (error) {
      if (!(error instanceof Error && lockTimedOut(error)) || attempt === 3)
        throw error;
      await delay(50 * attempt);
    }
  }
}

/** Build beside the live tables. Readers block only for the final atomic replacement. */
export async function rebuildMemberProjection(
  db: Db,
  source: EventSource,
  logger: Logger,
  { verify = false }: RebuildOptions = {},
)
{
  if (!db.lock) {
    throw new Error("Online members rebuild requires projection locking");
  }
  /** Hold the lock from the first read until the new rows are in place. */
  async function rebuildLocked(locked: Db)
  {
    const current = new ProjectionRunner(locked, source, logger);
    const rebuilt = new ProjectionRunner(locked, source, logger);
    await current.initialise(members);
    const liveCheckpoint = await current.checkpoint(members);
    await locked.transaction(removeReplay);
    await rebuilt.initialise(replayMembers);
    try {
      await rebuilt.run(replayMembers, { toSequence: liveCheckpoint });
      const unchanged = await sameState(locked);
      if (verify && !unchanged) {
        throw new Error("Rebuilt members state differs from the live projection");
      }
      const head = await source.head();
      await rebuilt.run(replayMembers, { toSequence: head });
      await switchTables(locked, !unchanged);
      return { previousSequence: liveCheckpoint, sequence: head, verified: verify, changed: !unchanged };
    } catch (error) {
      try {
        await locked.transaction(removeReplay);
      } catch (cleanupError) {
        throw new AggregateError(
          [error, cleanupError],
          "Members rebuild and cleanup failed",
          { cause: cleanupError },
        );
      }
      throw error;
    }
  }
  return db.lock(members.name, rebuildLocked);
}
