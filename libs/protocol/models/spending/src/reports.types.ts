/** @file Give the spending readers the exact filters and public rows accepted by Protocol. */

import type { z } from 'zod';

import type {
  spendingCallsQuerySchema, spendingCallsResponseSchema,
} from './spending.ts';
import type {
  spendingEffectsQuerySchema, spendingEffectsResponseSchema,
} from './spending-effects.ts';
import type {
  currentEffectsQuerySchema, currentEffectsResponseSchema,
} from './current-effects.ts';

/** Use the checked query when loading calls by the month in which the reservation was made. */
export type SpendingCallsQuery = z.infer<typeof spendingCallsQuerySchema>;
/** Return only a checked page of calls by the month in which the reservation was made. */
export type SpendingCallsResponse = z.infer<typeof spendingCallsResponseSchema>;

/** Use the checked query when loading individual changes recorded for a permit. */
export type SpendingEffectsQuery = z.infer<typeof spendingEffectsQuerySchema>;
/** Return only a checked page of individual changes recorded for a permit. */
export type SpendingEffectsResponse = z.infer<typeof spendingEffectsResponseSchema>;

/** Use the checked query when loading the latest charge for each permit. */
export type CurrentEffectsQuery = z.infer<typeof currentEffectsQuerySchema>;
/** Return only a checked page of the latest charge for each permit. */
export type CurrentEffectsResponse = z.infer<typeof currentEffectsResponseSchema>;
