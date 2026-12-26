import type { Logger } from '@opencrane/observability/service-logger.types';
import { ProjectionRunner, type EventSource } from '@opencrane/projections/runner';
import type { Db, Query } from '@opencrane/projections/db';
import { rows, sameRows, versions } from '@opencrane/projections/budgets/compare';
import { budgets, replayBudgets, budgetProjectionVersion } from './accounting.ts';
import type { RebuildOptions } from './accounting.types.ts';
/** Clear temporary budget rows and replay progress in the same transaction. */
async function removeReplay(db: Query) {
  await replayBudgets.drop(db);
  await db.query('DELETE FROM projection_events WHERE projection = $1', [replayBudgets.name]);
  await db.query('DELETE FROM projection_checkpoints WHERE name = $1', [replayBudgets.name]);
  await db.query('DELETE FROM projection_generations WHERE name = $1', [replayBudgets.name]);
}
/** Compare the rebuilt tables before replacing the live rows under the projection lock. */
async function rebuildLocked(db: Db, source: EventSource, logger: Logger, verify: boolean) {
  const runner = new ProjectionRunner(db, source, logger);
  await runner.initialise(budgets);
  await versions(db);
  const previousSequence = await runner.checkpoint(budgets);
  await db.transaction(removeReplay);
  await runner.initialise(replayBudgets);
  try {
    await runner.run(replayBudgets, { toSequence: previousSequence });
    const budgetsUnchanged = JSON.stringify(await rows(db, 'model_budgets')) === JSON.stringify(await rows(db, 'model_budgets_replay'));
    const callsUnchanged = await sameRows(db, 'model_budget_calls', 'reservation_id');
    const effectsUnchanged = await sameRows(db, 'model_budget_effects', 'event_id');
    const currentUnchanged = await sameRows(db, 'model_current_effects', 'permit_id');
    const unchanged = budgetsUnchanged && callsUnchanged && effectsUnchanged && currentUnchanged;
    if (verify && !unchanged) throw new Error('Rebuilt budgets state differs from the live projection');
    const sequence = await source.head();
    await runner.run(replayBudgets, { toSequence: sequence });
    await db.transaction(async tx => {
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
      if (!unchanged) await tx.query('UPDATE projection_generations SET generation = generation + 1 WHERE name = $1', [budgets.name]);
      await tx.query('INSERT INTO projection_versions VALUES ($1, $2) ON CONFLICT (name) DO UPDATE SET version = $2', [budgets.name, budgetProjectionVersion]);
    });
    return { previousSequence, sequence, verified: verify, changed: !unchanged };
  } catch (error) {
    await db.transaction(removeReplay).catch((cleanupError: unknown) => {
      throw new AggregateError([error, cleanupError], 'Budget rebuild and cleanup failed');
    });
    throw error;
  }
}
/** Replay into a shadow table and atomically replace the live projection, without reactions. */
export async function rebuildBudgetProjection(db: Db, source: EventSource, logger: Logger, { verify = false }: RebuildOptions = {}) {
  if (!db.lock) throw new Error('Budget rebuild requires projection locking');
  return db.lock(budgets.name, locked => rebuildLocked(locked, source, logger, verify));
}
/** Upgrade legacy rows before the worker resumes from its existing checkpoint. */
export async function initialiseBudgetProjection(db: Db, source: EventSource, logger: Logger) {
  if (!db.lock) throw new Error('Budget upgrade requires projection locking');
  await db.lock(budgets.name, async locked => {
    await new ProjectionRunner(locked, source, logger).initialise(budgets);
    await versions(locked);
    const result = await locked.query<{ version: number }>('SELECT version FROM projection_versions WHERE name = $1', [budgets.name]);
    if ((result.rows[0]?.version ?? 1) < budgetProjectionVersion) await rebuildLocked(locked, source, logger, false);
  });
}
