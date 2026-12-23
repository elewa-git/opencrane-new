import {
  budgetSummarySchema, effectDetailResponseSchema, effectListResponseSchema,
  type BudgetSummary, type EffectDetail, type EffectStatus,
} from '@opencrane/protocol';
import { z } from 'zod';

const budgetResponseSchema = z.object({ budget: budgetSummarySchema });

export type ReadResult<T> =
  | { state: 'ready'; value: T }
  | { state: 'failed' | 'unavailable' | 'access_changed' | 'not_found' };

export type SpendingReadState = 'loading' | 'ready' | 'failed' | 'unavailable';

/** Fetch the budget separately so call review can remain available if totals fail to load. */
export async function readBudget(signal: AbortSignal): Promise<ReadResult<BudgetSummary>> {
  const result = await readResponse('/api/org/models', budgetResponseSchema, signal);
  return extractBudget(result);
}

/** Read the call list without requesting detailed evidence for every entry. */
export async function readEffects(signal: AbortSignal): Promise<ReadResult<EffectStatus[]>> {
  const result = await readResponse('/api/org/effects', effectListResponseSchema, signal);
  return extractEffects(result);
}

/** Fetch the evidence for the single call selected for review. */
export function readEffect(
  permitId: string,
  signal: AbortSignal,
): Promise<ReadResult<EffectDetail>> {
  const path = `/api/org/effects/${encodeURIComponent(permitId)}`;
  return readResponse(path, effectDetailResponseSchema, signal);
}

/** Validate spending replies and distinguish access loss from a temporary failure. */
async function readResponse<T>(
  path: string,
  schema: z.ZodType<T>,
  signal: AbortSignal,
): Promise<ReadResult<T>> {
  try {
    const response = await fetch(path, { signal });
    if (response.status === 401 || response.status === 403) {
      return { state: 'access_changed' };
    }
    if (response.status === 503) return { state: 'unavailable' };
    if (response.status === 404) return { state: 'not_found' };
    if (!response.ok) return { state: 'failed' };
    const raw: unknown = await response.json();
    const parsed = schema.safeParse(raw);
    if (!parsed.success) return { state: 'failed' };
    return { state: 'ready', value: parsed.data };
  } catch {
    return { state: 'failed' };
  }
}

/** Unwrap a confirmed budget while preserving the original failure state. */
function extractBudget(
  result: ReadResult<z.infer<typeof budgetResponseSchema>>,
): ReadResult<BudgetSummary> {
  if (result.state !== 'ready') return result;
  return { state: 'ready', value: result.value.budget };
}

/** Preserve a failed read so it cannot be mistaken for an empty list of calls. */
function extractEffects(
  result: ReadResult<z.infer<typeof effectListResponseSchema>>,
): ReadResult<EffectStatus[]> {
  if (result.state !== 'ready') return result;
  return { state: 'ready', value: result.value.effects };
}

const spendingChoiceRefusalSchema = z.object({
  status: z.literal('refused'),
  reason: z.literal('spending_choice_unavailable'),
}).strict();

/** Distinguish a rejected budget entry from a save whose outcome is unknown. */
export async function readBudgetSave(response: Response) {
  if (!response.ok && response.status !== 422) {
    throw new Error('Budget save was not confirmed');
  }
  const raw: unknown = await response.json();
  if (response.status === 422) {
    const refusal = spendingChoiceRefusalSchema.safeParse(raw);
    if (refusal.success) return { state: 'choice_unavailable' as const };
  }
  if (!response.ok) throw new Error('Budget save was not confirmed');
  const result = budgetResponseSchema.parse(raw);
  return { state: 'confirmed' as const, budget: result.budget };
}
