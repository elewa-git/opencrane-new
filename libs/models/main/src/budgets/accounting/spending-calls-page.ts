/** @file Page through calls by reservation date, even when payment arrives in a later month. */

import type { SpendingCallsQuery, SpendingCallsResponse } from '@opencrane/protocol';
import type { BudgetPageOptions as ReadOptions } from '../budget-page.types.ts';
import { readSpendingCalls, type SpendingCall } from './accounting.ts';
import { continuation, SpendingRestart } from './spending-calls-cursor.ts';

/** Show the reservation and recorded cost without including private call details. */
function safeRow(call: SpendingCall): SpendingCallsResponse['rows'][number] {
  const { reservationId, permitId, position, payingGroupId, assistantId, reservedAt,
    day, month, heldCents, settledCents, evidence } = call;
  return { reservationId, permitId, position, payingGroupId, assistantId, reservedAt,
    day, month, heldCents, settledCents, evidence };
}

/** Require the budget projection to cover the requested silo before returning call costs. */
async function loadPage(options: ReadOptions, query: SpendingCallsQuery, secret: string) {
  const deadline = performance.now() + 2000;
  const cursor = continuation(secret, options.silo, query);
  const position = await options.store.head(`budget-${options.silo}`, deadline);
  const input = { after: cursor.after, limit: query.limit, payingGroupId: query.payingGroupId,
    assistantId: query.assistantId, month: query.month };
  const page = await readSpendingCalls(options.modelDb, options.silo, input, deadline);
  if (page.sequence < position) throw new Error('Spending unavailable');
  // Detect a replacement between the reader's checkpoint query and its call rows.
  const progress = await options.modelDb.query<{ generation: string }>(
    'SELECT generation FROM projection_generations WHERE name = $1',
    ['model-budgets'], { deadline });
  const current = progress.rows[0];
  if (!current) throw new Error('Spending unavailable');
  if (Number(current.generation) !== page.generation ||
    cursor.generation !== undefined && cursor.generation !== page.generation) {
    throw new SpendingRestart();
  }
  const rows = page.rows.map(safeRow);
  let next: string | null = null;
  if (page.next !== null) next = cursor.next(page.generation, page.next);
  return { rows, next, sequence: page.sequence, generation: page.generation };
}

export { loadPage };
