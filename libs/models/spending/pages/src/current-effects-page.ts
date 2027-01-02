/** @file Show the latest amount for each charge and flag disagreements in the saved reports. */

import { continuation, SpendingRestart } from '@opencrane/models-spending-cursors/current';
import type { CurrentEffectsQuery, CurrentEffectsResponse }
  from '@opencrane/protocol-models-spending/types';
import type { BudgetPageOptions } from '@opencrane/budgets-pages/types';
import { readCurrentEffects } from '@opencrane/budgets-accounting/pages';
import { spendingPageTimeoutMs } from '@opencrane/budgets-accounting/types';
import { pageReplaced } from './spending-page.ts';

type CurrentEffect = Awaited<ReturnType<typeof readCurrentEffects>>['rows'][number];

/** Keep the reported charge and its conflicts visible without exposing private evidence. */
function safeRow(record: CurrentEffect): CurrentEffectsResponse['rows'][number]
{
  const { permitId, position, payingGroupId, assistantId, reservedAt, heldCents,
    settledCents, state, conflict, budgetPosition, effectPosition } = record;
  return { permitId, position, payingGroupId, assistantId, reservedAt, heldCents,
    settledCents, state, conflict, budgetPosition, effectPosition };
}

/** Check current charges against one log position and the original page generation. */
async function loadPage(
  options: BudgetPageOptions,
  query: CurrentEffectsQuery,
  secret: string,
): Promise<CurrentEffectsResponse>
{
  const deadline = performance.now() + spendingPageTimeoutMs;
  const cursor = continuation(secret, options.silo, query);
  // Include effect streams. Later activity does not change the required position.
  const position = await options.store.head(undefined, deadline);
  const input = { after: cursor.after, limit: query.limit };
  const page = await readCurrentEffects(options.modelDb, options.silo, position, input, deadline);
  if (pageReplaced(page.generation, cursor.generation))
    throw new SpendingRestart();

  const rows = page.rows.map(safeRow);
  let next: string | null = null;
  if (page.next !== null)
    next = cursor.next(page.generation, page.next);
  return { rows, next, sequence: page.sequence, generation: page.generation };
}

export { loadPage };
