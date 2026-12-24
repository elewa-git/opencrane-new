/** @file Share the checked gateway receipt with the budget settlement code. */
import type { z } from 'zod';

import type { effectObservedDataSchema, effectUncertainDataSchema } from './effects.ts';

/** Describe one completed call after the gateway report has passed validation. */
export type EffectObservedData = z.infer<typeof effectObservedDataSchema>;

/** Keep the reason a charge is uncertain alongside the Computer and its permit. */
export type EffectUncertainData = z.infer<typeof effectUncertainDataSchema>;
