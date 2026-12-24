/** @file Restore a missing default payer without replacing a saved spending limit. */

import { envelope } from '@opencrane/event-store/model-event';
import type { EventStore } from '@opencrane/event-store/jetstream';
import { applyBudget } from '@opencrane/budgets-replay';
import { emptyBudget } from '@opencrane/budgets-replay/snapshot';
import { history } from '@opencrane/event-store/event-history';
import { z } from 'zod';

/** Run with budget writers stopped or under the leadership lease; each migration appends once. */
export async function migrateBudgetDefault(store: EventStore, silo: string,
  defaultPayingGroupId: string) {
  z.string().min(1).parse(defaultPayingGroupId);
  const rows = await history(store, `budget-${silo}`, silo);
  if (!rows.length) return; // Fresh installations are seeded by the actor.
  const state = emptyBudget();
  for (const row of rows) applyBudget(state, row.event, row.sequence);
  if (state.defaultPayingGroupId) return;
  const event = envelope(silo, `budget-${silo}`, 'budget.ceiling_set', { scope: 'global',
    dailyCeilingCents: state.dailyCeilingCents, ceilingCents: state.ceilingCents,
    defaultPayingGroupId, setBy: 'installation' });
  const result = await store.append({ event, expectedSequence: rows.at(-1)!.sequence });
  if (result.status !== 'appended') {
    throw new Error('Budget default migration append failed; retry with writers stopped');
  }
}
