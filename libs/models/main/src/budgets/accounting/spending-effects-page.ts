/** @file List each recorded change to a charge, keeping its original order in the silo log. */

import type { SpendingEffectsQuery, SpendingEffectsResponse } from '@opencrane/protocol';
import type { BudgetPageOptions as ReadOptions } from '../budget-page.types.ts';
import { readSpendingEffects } from './accounting.ts';
import { continuation, SpendingRestart } from './spending-effects-cursor.ts';

type SavedEffect = Awaited<ReturnType<typeof readSpendingEffects>>['rows'][number];
/** Return the saved report without revealing private evidence or error details. */
function safeRow(record: SavedEffect): SpendingEffectsResponse['rows'][number] {
  const { eventId, permitId, position, time, type, outcome, costCents, settledCents,
    resolvedBy, changeRef } = record;
  return { eventId, permitId, position, time, type, outcome, costCents, settledCents,
    resolvedBy, changeRef };
}

/** Include saved effect reports only after the projection covers the whole log position. */
async function loadPage(options: ReadOptions, query: SpendingEffectsQuery, secret: string) {
  const deadline = performance.now() + 2000;
  const cursor = continuation(secret, options.silo, query);
  // Include effect streams and capture once; later activity does not change this read.
  const position = await options.store.head(undefined, deadline);
  const input = { after: cursor.after, limit: query.limit, permitId: query.permitId };
  const page = await readSpendingEffects(options.modelDb, options.silo, input, deadline);
  if (page.sequence < position) throw new Error('Spending unavailable');
  // Detect a replacement between the reader's checkpoint query and its effect rows.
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
