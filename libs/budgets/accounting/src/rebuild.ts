/** @file Check all four spending tables under one lock before replacing their live rows. */

import type { Logger } from '@opencrane/observability/service-logger.types';
import { ProjectionRunner } from '@opencrane/projections/runner';
import type { EventSource } from '@opencrane/projections/models/event-source';
import type { Db, Query } from '@opencrane/projections/db';
import { BudgetRecordKey, sameBudgetRows, sameRows, versions }
  from '@opencrane/projections-budgets/compare';

import { budgets, replayBudgets } from './accounting.ts';
import { budgetProjectionVersion, type RebuildOptions } from './accounting.types.ts';

/** Clear temporary budget rows and replay progress in the same transaction. */
async function removeReplay(db: Query)
{
  await replayBudgets.drop(db);
  await db.query('DELETE FROM projection_events WHERE projection = $1', [replayBudgets.name]);
  await db.query('DELETE FROM projection_checkpoints WHERE name = $1', [replayBudgets.name]);
  await db.query('DELETE FROM projection_generations WHERE name = $1', [replayBudgets.name]);
}
/** Compare the rebuilt tables before replacing the live rows under the projection lock. */
async function rebuildLocked(db: Db, source: EventSource, logger: Logger, verify: boolean)
{
  const runner = new ProjectionRunner(db, source, logger);
  await runner.initialise(budgets);
  await versions(db);
  const previousSequence = await runner.checkpoint(budgets);
  await db.transaction(removeReplay);
  await runner.initialise(replayBudgets);
  try {
    await runner.run(replayBudgets, { toSequence: previousSequence });
    const budgetsUnchanged = await sameBudgetRows(db);
    const callsUnchanged = await sameRows(db, 'model_budget_calls', BudgetRecordKey.Reservation);
    const effectsUnchanged = await sameRows(db, 'model_budget_effects', BudgetRecordKey.Event);
    const currentUnchanged = await sameRows(db, 'model_current_effects', BudgetRecordKey.Permit);
    const unchanged = budgetsUnchanged && callsUnchanged && effectsUnchanged && currentUnchanged;
    if (verify && !unchanged)
      throw new Error('Rebuilt budgets state differs from the live projection');
    const sequence = await source.head();
    await runner.run(replayBudgets, { toSequence: sequence });
    /** Replace every table and checkpoint in the same projection transaction. */
    async function replaceLiveRows(tx: Query)
    {
      await tx.query("SET LOCAL lock_timeout = '250ms'");
      await tx.query(`LOCK TABLE model_budgets, model_budgets_replay,
        model_budget_calls, model_budget_calls_replay,
        model_budget_effects, model_budget_effects_replay,
        model_current_effects, model_current_effects_replay IN ACCESS EXCLUSIVE MODE`);
      // Retain the live table object and its reader grants.
      await tx.query('TRUNCATE model_budgets');
      await tx.query('INSERT INTO model_budgets SELECT * FROM model_budgets_replay');
      await tx.query('TRUNCATE model_budget_calls');
      await tx.query('INSERT INTO model_budget_calls SELECT * FROM model_budget_calls_replay');
      await tx.query('TRUNCATE model_budget_effects');
      await tx.query('INSERT INTO model_budget_effects SELECT * FROM model_budget_effects_replay');
      await tx.query('TRUNCATE model_current_effects');
      await tx.query('INSERT INTO model_current_effects SELECT * FROM model_current_effects_replay');
      await replayBudgets.drop(tx);
      await tx.query('DELETE FROM projection_events WHERE projection = $1', [budgets.name]);
      await tx.query('UPDATE projection_events SET projection = $1 WHERE projection = $2', [budgets.name, replayBudgets.name]);
      await tx.query('DELETE FROM projection_checkpoints WHERE name = $1', [budgets.name]);
      await tx.query('UPDATE projection_checkpoints SET name = $1 WHERE name = $2', [budgets.name, replayBudgets.name]);
      await tx.query('DELETE FROM projection_generations WHERE name = $1', [replayBudgets.name]);
      if (!unchanged)
        await tx.query('UPDATE projection_generations SET generation = generation + 1 WHERE name = $1', [budgets.name]);
      await tx.query('INSERT INTO projection_versions VALUES ($1, $2) ON CONFLICT (name) DO UPDATE SET version = $2', [budgets.name, budgetProjectionVersion]);
    }
    await db.transaction(replaceLiveRows);
    return { previousSequence, sequence, verified: verify, changed: !unchanged };
  } catch (error) {
    try {
      await db.transaction(removeReplay);
    } catch (cleanupError) {
      throw new AggregateError(
        [error, cleanupError],
        'Budget rebuild and cleanup failed',
        { cause: cleanupError },
      );
    }
    throw error;
  }
}

/** Replay into temporary tables and replace the live projection without triggering reactions. */
export async function rebuildBudgetProjection(
  db: Db, source: EventSource, logger: Logger, { verify = false }: RebuildOptions = {},
)
{
  if (!db.lock)
    throw new Error('Budget rebuild requires projection locking');

  /** Keep both replay passes on the connection holding the projection lock. */
  function rebuild(locked: Db)
  {
    return rebuildLocked(locked, source, logger, verify);
  }

  return db.lock(budgets.name, rebuild);
}

/** Upgrade legacy rows before the worker resumes from its existing checkpoint. */
export async function initialiseBudgetProjection(db: Db, source: EventSource, logger: Logger)
{
  if (!db.lock)
    throw new Error('Budget upgrade requires projection locking');

  /** Check the installed version before deciding whether to replay earlier events. */
  async function upgrade(locked: Db)
  {
    const runner = new ProjectionRunner(locked, source, logger);
    await runner.initialise(budgets);
    await versions(locked);
    const result = await locked.query<{ version: number }>(
      'SELECT version FROM projection_versions WHERE name = $1', [budgets.name],
    );
    if ((result.rows[0]?.version ?? 1) < budgetProjectionVersion)
      await rebuildLocked(locked, source, logger, false);
  }

  await db.lock(budgets.name, upgrade);
}
