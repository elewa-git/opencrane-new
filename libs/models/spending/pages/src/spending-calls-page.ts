/** @file Page through calls by reservation date, even when payment arrives in a later month. */

import { continuation, SpendingRestart } from '@opencrane/models-spending-cursors/calls';
import type { SpendingCallsQuery, SpendingCallsResponse }
  from '@opencrane/protocol-models-spending/types';
import type { BudgetPageOptions } from '@opencrane/budgets-pages/types';
import { readSpendingCalls } from '@opencrane/budgets-accounting/pages';
import type { SpendingCall } from '@opencrane/budgets-accounting/types';
import { spendingPageTimeoutMs } from '@opencrane/budgets-accounting/types';
import { pageReplaced, spendingGeneration } from './spending-page.ts';

/** Show the reservation and recorded cost without including private call details. */
function safeRow(call: SpendingCall): SpendingCallsResponse['rows'][number]
{
  const { reservationId, permitId, position, payingGroupId, assistantId, reservedAt,
    day, month, heldCents, settledCents, evidence } = call;
  return { reservationId, permitId, position, payingGroupId, assistantId, reservedAt,
    day, month, heldCents, settledCents, evidence };
}

/** Require the budget projection to cover the requested silo before returning call costs. */
async function loadPage(
  options: BudgetPageOptions,
  query: SpendingCallsQuery,
  secret: string,
): Promise<SpendingCallsResponse>
{
  const deadline = performance.now() + spendingPageTimeoutMs;
  const cursor = continuation(secret, options.silo, query);
  const position = await options.store.head(`budget-${options.silo}`, deadline);
  const input = { after: cursor.after, limit: query.limit, payingGroupId: query.payingGroupId,
    assistantId: query.assistantId, month: query.month };
  const page = await readSpendingCalls(options.modelDb, options.silo, input, deadline);
  const current = await spendingGeneration(options.modelDb, page.sequence, position, deadline);
  if (pageReplaced(page.generation, cursor.generation, current))
    throw new SpendingRestart();

  const rows = page.rows.map(safeRow);
  let next: string | null = null;
  if (page.next !== null)
    next = cursor.next(page.generation, page.next);
  return { rows, next, sequence: page.sequence, generation: page.generation };
}

export { loadPage };
