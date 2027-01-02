/**
 * @file Rebuild the tool register from the event log while people keep using it.
 *
 * Operators run this when the tables may be wrong. It fills a second set of tables, then swaps the
 * rows and the saved position in one transaction.
 */
import type { Logger } from "@opencrane/observability/service-logger.types";
import { setTimeout as delay } from "node:timers/promises";
import { lockTimedOut, type Db, type Query } from "@opencrane/projections/db";
import {
  mcpCatalogue,
  replayMcpCatalogue,
  replayMcpCatalogueTables,
} from "@opencrane/projections-tools-register";
import { ProjectionRunner } from "@opencrane/projections/runner";
import type { EventSource } from '@opencrane/projections/models/event-source';

import type { RebuildOptions } from './models/rebuild-options.model.ts';
import { tableText } from './table-rows.infra.ts';

/** Clear the temporary tables and progress left by this or an interrupted rebuild. */
async function removeMcpReplay(tx: Query): Promise<void>
{
  await replayMcpCatalogue.drop(tx);
  await tx.query("DELETE FROM projection_events WHERE projection = $1", [
    replayMcpCatalogue.name,
  ]);
  await tx.query("DELETE FROM projection_checkpoints WHERE name = $1", [
    replayMcpCatalogue.name,
  ]);
  await tx.query("DELETE FROM projection_generations WHERE name = $1", [
    replayMcpCatalogue.name,
  ]);
}

/** Say whether the rebuilt tables match the live ones. */
async function sameMcpState(db: Query): Promise<boolean>
{
  const comparisons = await Promise.all([
    Promise.all([
      tableText(db, "mcp_publication_records", "silo, position"),
      tableText(db, replayMcpCatalogueTables.publications, "silo, position"),
    ]),
    Promise.all([
      tableText(db, "mcp_catalogue", "silo, server_id"),
      tableText(db, replayMcpCatalogueTables.catalogue, "silo, server_id"),
    ]),
    Promise.all([
      tableText(db, "mcp_tool_modes", "silo, server_id, tool_name"),
      tableText(db, replayMcpCatalogueTables.toolModes, "silo, server_id, tool_name"),
    ]),
  ]);
  for (const [current, rebuilt] of comparisons)
  {
    if (current !== rebuilt)
      return false;
  }
  return true;
}

/** Replace the live rows and position together. Try three times when readers hold the tables. */
async function switchMcpTables(db: Db, changed: boolean): Promise<void>
{
  /** Replace the live rows, position and history of applied events together. */
  async function switchRows(tx: Query): Promise<void>
  {
    await tx.query("SET LOCAL lock_timeout = '250ms'");
    await tx.query(`LOCK TABLE mcp_catalogue, mcp_tool_modes, mcp_publication_records,
      ${replayMcpCatalogueTables.publications},
      ${replayMcpCatalogueTables.catalogue}, ${replayMcpCatalogueTables.toolModes}
      IN ACCESS EXCLUSIVE MODE`);
    await tx.query("TRUNCATE mcp_catalogue, mcp_tool_modes, mcp_publication_records");
    await tx.query(`INSERT INTO mcp_catalogue SELECT * FROM ${replayMcpCatalogueTables.catalogue}`);
    await tx.query(`INSERT INTO mcp_tool_modes SELECT * FROM ${replayMcpCatalogueTables.toolModes}`);
    await tx.query(`INSERT INTO mcp_publication_records
      SELECT * FROM ${replayMcpCatalogueTables.publications}`);
    await replayMcpCatalogue.drop(tx);
    await tx.query("DELETE FROM projection_events WHERE projection = $1", [mcpCatalogue.name]);
    await tx.query("UPDATE projection_events SET projection = $1 WHERE projection = $2", [
      mcpCatalogue.name,
      replayMcpCatalogue.name,
    ]);
    await tx.query("DELETE FROM projection_checkpoints WHERE name = $1", [mcpCatalogue.name]);
    await tx.query("UPDATE projection_checkpoints SET name = $1 WHERE name = $2", [
      mcpCatalogue.name,
      replayMcpCatalogue.name,
    ]);
    await tx.query("DELETE FROM projection_generations WHERE name = $1", [replayMcpCatalogue.name]);
    // Like members: a repair that changed state starts a new generation, so readers reload.
    if (changed) {
      await tx.query("UPDATE projection_generations SET generation = generation + 1 WHERE name = $1", [mcpCatalogue.name]);
    }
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

/** Build the MCP catalogue beside the live tables and replace their contents atomically. */
export async function rebuildMcpCatalogueProjection(
  db: Db,
  source: EventSource,
  logger: Logger,
  { verify = false }: RebuildOptions = {},
)
{
  if (!db.lock) {
    throw new Error("Online MCP catalogue rebuild requires projection locking");
  }
  /** Hold the lock from the first read until the new rows are in place. */
  async function rebuildLocked(locked: Db)
  {
    const current = new ProjectionRunner(locked, source, logger);
    const rebuilt = new ProjectionRunner(locked, source, logger);
    await current.initialise(mcpCatalogue);
    const liveCheckpoint = await current.checkpoint(mcpCatalogue);
    await locked.transaction(removeMcpReplay);
    await rebuilt.initialise(replayMcpCatalogue);
    try {
      await rebuilt.run(replayMcpCatalogue, { toSequence: liveCheckpoint });
      const unchanged = await sameMcpState(locked);
      if (verify && !unchanged) {
        throw new Error("Rebuilt MCP catalogue state differs from the live projection");
      }
      const head = await source.head();
      await rebuilt.run(replayMcpCatalogue, { toSequence: head });
      await switchMcpTables(locked, !unchanged);
      return { previousSequence: liveCheckpoint, sequence: head, verified: verify, changed: !unchanged };
    } catch (error) {
      try {
        await locked.transaction(removeMcpReplay);
      } catch (cleanupError) {
        throw new AggregateError(
          [error, cleanupError],
          "MCP catalogue rebuild and cleanup failed",
          { cause: cleanupError },
        );
      }
      throw error;
    }
  }
  return db.lock(mcpCatalogue.name, rebuildLocked);
}
