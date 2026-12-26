/** @file Connect the saved budget, the original call and the token counts used for settlement. */
import type { z } from 'zod';

import type { modelUsageSchema } from '@opencrane/events-models-usage';

import type { callSchema } from '@opencrane/budgets-reservations';
import type { stateSchema } from './snapshot.ts';

/** Preserve the counts reported for each kind of token on a saved receipt. */
export type ReportedUsage = z.infer<typeof modelUsageSchema>;

/** Identify the turn, payer and tariff used to place a hold. */
export type ModelCall = z.infer<typeof callSchema>;

/** Keep the running limits, holds and stops for a single silo. */
export type BudgetState = z.infer<typeof stateSchema>;

/** Supply the measured token counts needed to verify a model charge. */
export type ModelUsage = {
  /** Include all prompt tokens in this count, including cached input. */
  inputTokens: number;
  /** Count tokens returned by the model. */
  outputTokens: number;
  /** Count input tokens read from the provider cache. */
  cachedInputTokens?: number | undefined;
  /** Count input tokens saved to the provider cache. */
  cacheWriteTokens?: number | undefined;
};
