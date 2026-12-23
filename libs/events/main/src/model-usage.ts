import { z } from 'zod';

// Observations and settlements need the same counts to reproduce the original price.
export const modelUsageSchema = z.object({
  inputTokens: z.int().nonnegative(), outputTokens: z.int().nonnegative(),
  cachedInputTokens: z.int().nonnegative().optional(), cacheWriteTokens: z.int().nonnegative().optional(),
  priceTableId: z.string().min(1),
}).strict();
