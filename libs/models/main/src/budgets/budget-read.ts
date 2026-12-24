import type { z } from 'zod';
import type { EventStore } from '@opencrane/event-store';
import type { Query } from '@opencrane/projections/db';
import { applyBudget, stateSchema, type BudgetState } from './state.ts';

/**
 * Load the saved spending summary and, when the event store is available, catch up with charges
 * the database has yet to apply.
 */
export async function readBudget(db: Query, silo: string,
  store?: EventStore): Promise<BudgetState> {
  const result = await db.query<{ state: z.input<typeof stateSchema> }>(
    'SELECT state FROM model_budgets WHERE silo = $1', [silo]);
  if (!result.rows[0]) {
    throw new Error('Budget not initialised');
  }
  const state = stateSchema.parse(result.rows[0].state);
  if (!store) {
    return state;
  }

  // Apply only newer events. A stopped worker must not leave the card showing old money.
  const deadline = store.clock.now() + 10_000;
  const rows = store.readStream(`budget-${silo}`, state.sequence + 1, deadline);
  for await (const row of rows) {
    if (row.event.silo !== silo) {
      throw new Error('Budget silo mismatch');
    }
    applyBudget(state, row.event, row.sequence);
  }
  return state;
}
