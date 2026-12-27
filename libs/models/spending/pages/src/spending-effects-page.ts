/** @file List each recorded change to a charge, keeping its original order in the silo log. */

import { continuation, SpendingRestart } from '@opencrane/models-spending-cursors/effects';
import type { SpendingEffectsQuery, SpendingEffectsResponse }
  from '@opencrane/protocol-models-spending/types';
import type { BudgetPageOptions } from '@opencrane/budgets-pages/types';
import { readSpendingEffects } from '@opencrane/budgets-accounting/pages';
import { spendingPageTimeoutMs } from '@opencrane/budgets-accounting/types';
import { pageReplaced, spendingGeneration } from './spending-page.ts';

type SavedEffect = Awaited<ReturnType<typeof readSpendingEffects>>['rows'][number];

/** Return the saved report without revealing private evidence or error details. */
function safeRow(record: SavedEffect): SpendingEffectsResponse['rows'][number]
{
  const { eventId, permitId, position, time, type, outcome, costCents, settledCents,
    resolvedBy, changeRef } = record;
  return { eventId, permitId, position, time, type, outcome, costCents, settledCents,
    resolvedBy, changeRef };
}

/** Include saved effect reports only after the projection covers the whole log position. */
async function loadPage(
  options: BudgetPageOptions,
  query: SpendingEffectsQuery,
  secret: string,
): Promise<SpendingEffectsResponse>
{
  const deadline = performance.now() + spendingPageTimeoutMs;
  const cursor = continuation(secret, options.silo, query);
  // Include effect streams. Later activity does not change the required position.
  const position = await options.store.head(undefined, deadline);
  const input = { after: cursor.after, limit: query.limit, permitId: query.permitId };
  const page = await readSpendingEffects(options.modelDb, options.silo, input, deadline);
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
