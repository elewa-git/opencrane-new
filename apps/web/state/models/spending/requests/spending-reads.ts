/** @file Read and validate spending summaries, individual calls and their evidence for the page. */

import {
  budgetResponseSchema, spendingChoiceRefusalSchema,
} from '@opencrane/protocol-models-budgets';
import type { BudgetSummary } from '@opencrane/protocol-models-budgets/types';
import {
  effectDetailResponseSchema, effectListResponseSchema,
} from '@opencrane/protocol-models-effects';
import type { EffectDetail, EffectStatus } from '@opencrane/protocol-models-effects/types';
import type { z } from 'zod';
import { BudgetEditorSaveState } from '../limits/budget-limit.types';
import { ReadStatus, type ReadResult } from '../spending.types';

/** Fetch the budget separately so call review can remain available if totals fail to load. */
export async function readBudget(signal: AbortSignal): Promise<ReadResult<BudgetSummary>>
{
  const result = await readResponse('/api/org/models', budgetResponseSchema, signal);
  return extractBudget(result);
}

/** Read the call list without requesting detailed evidence for every entry. */
export async function readEffects(signal: AbortSignal): Promise<ReadResult<EffectStatus[]>>
{
  const result = await readResponse('/api/org/effects', effectListResponseSchema, signal);
  return extractEffects(result);
}

/** Fetch the evidence for the single call selected for review. */
export function readEffect(
  permitId: string,
  signal: AbortSignal,
): Promise<ReadResult<EffectDetail>>
{
  const path = `/api/org/effects/${encodeURIComponent(permitId)}`;
  return readResponse(path, effectDetailResponseSchema, signal);
}

/** Validate spending replies and distinguish access loss from a temporary failure. */
async function readResponse<T>(
  path: string,
  schema: z.ZodType<T>,
  signal: AbortSignal,
): Promise<ReadResult<T>>
{
  try {
    const response = await fetch(path, { signal });
    if (response.status === 401 || response.status === 403)
    {
      return { state: ReadStatus.AccessChanged };
    }
    if (response.status === 503)
      return { state: ReadStatus.Unavailable };
    if (response.status === 404)
      return { state: ReadStatus.NotFound };
    if (!response.ok)
      return { state: ReadStatus.Failed };
    const parsed = schema.safeParse(await response.json());
    if (!parsed.success)
      return { state: ReadStatus.Failed };
    return { state: ReadStatus.Ready, value: parsed.data };
  } catch {
    return { state: ReadStatus.Failed };
  }
}

/** Unwrap a confirmed budget while preserving the original failure state. */
function extractBudget(
  result: ReadResult<z.infer<typeof budgetResponseSchema>>,
): ReadResult<BudgetSummary>
{
  if (result.state !== ReadStatus.Ready)
    return result;
  return { state: ReadStatus.Ready, value: result.value.budget };
}

/** Preserve a failed read so it cannot be mistaken for an empty list of calls. */
function extractEffects(
  result: ReadResult<z.infer<typeof effectListResponseSchema>>,
): ReadResult<EffectStatus[]>
{
  if (result.state !== ReadStatus.Ready)
    return result;
  return { state: ReadStatus.Ready, value: result.value.effects };
}

/** Distinguish a rejected budget entry from a save whose outcome is unknown. */
export async function readBudgetSave(response: Response)
{
  if (!response.ok && response.status !== 422)
  {
    throw new Error('Budget save was not confirmed');
  }
  if (response.status === 422)
  {
    const refusal = spendingChoiceRefusalSchema.safeParse(await response.json());
    if (refusal.success)
      return { state: BudgetEditorSaveState.ChoiceUnavailable } as const;
    throw new Error('Budget save was not confirmed');
  }
  const result = budgetResponseSchema.parse(await response.json());
  return { state: BudgetEditorSaveState.Confirmed, budget: result.budget } as const;
}
