/** @file Show the latest amount for each charge and flag disagreements in the saved reports. */

import type { CurrentEffectsQuery, CurrentEffectsResponse } from '@opencrane/protocol';
import type { BudgetPageOptions as ReadOptions } from '../budget-page.types.ts';
import { readCurrentEffects } from './accounting.ts';
import { continuation, SpendingRestart } from './current-effects-cursor.ts';

type CurrentEffect = Awaited<ReturnType<typeof readCurrentEffects>>['rows'][number];
/** Keep the reported charge and its conflicts visible without exposing private evidence. */
function safeRow(record: CurrentEffect): CurrentEffectsResponse['rows'][number] {
  const { permitId, position, payingGroupId, assistantId, reservedAt, heldCents,
    settledCents, state, conflict, budgetPosition, effectPosition } = record;
  return { permitId, position, payingGroupId, assistantId, reservedAt, heldCents,
    settledCents, state, conflict, budgetPosition, effectPosition };
}

/** Check current charges against one log position and the original page generation. */
async function loadPage(options: ReadOptions, query: CurrentEffectsQuery, secret: string) {
  const deadline = performance.now() + 2000;
  const cursor = continuation(secret, options.silo, query);
  // Include effect streams and capture once; later activity does not change this read.
  const position = await options.store.head(undefined, deadline);
  const input = { after: cursor.after, limit: query.limit };
  const page = await readCurrentEffects(options.modelDb, options.silo, position, input, deadline);
  if (cursor.generation !== undefined && cursor.generation !== page.generation) {
    throw new SpendingRestart();
  }
  const rows = page.rows.map(safeRow);
  let next: string | null = null;
  if (page.next !== null) next = cursor.next(page.generation, page.next);
  return { rows, next, sequence: page.sequence, generation: page.generation };
}

export { loadPage };
