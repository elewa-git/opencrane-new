/** @file Read a checked budget snapshot and replay any newer charges when requested. */

import type { z } from 'zod';

import type { EventStore } from '@opencrane/event-store/jetstream';
import type { Query } from '@opencrane/projections/db';

import { applyBudget } from '@opencrane/budgets-replay';
import { stateSchema } from '@opencrane/budgets-replay/snapshot';
import type { BudgetState } from '@opencrane/budgets-replay/types';

const replayTimeoutMs = 10_000;

/**
 * Read the saved summary within the caller's optional database deadline.
 * Supplying an event store also replays newer charges under a separate time limit.
 */
export async function readBudget(
  db: Query, silo: string, store?: EventStore, ...options: [read?: Parameters<Query['query']>[2]]
): Promise<BudgetState>
{
  const result = await db.query<{ state: z.input<typeof stateSchema> }>(
    'SELECT state FROM model_budgets WHERE silo = $1', [silo], ...options);
  if (!result.rows[0]) {
    throw new Error('Budget not initialised');
  }
  const state = stateSchema.parse(result.rows[0].state);
  if (!store) {
    return state;
  }

  // Apply only newer events. A stopped worker must not leave the card showing old money.
  const deadline = store.clock.now() + replayTimeoutMs;
  const rows = store.readStream(`budget-${silo}`, state.sequence + 1, deadline);
  for await (const row of rows) {
    if (row.event.silo !== silo) {
      throw new Error('Budget silo mismatch');
    }
    applyBudget(state, row.event, row.sequence);
  }
  return state;
}
