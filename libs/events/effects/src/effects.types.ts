/** @file Share the checked gateway receipt with the budget settlement code. */
import type { z } from 'zod';

import type { effectObservedDataSchema } from './effects.ts';

/** Describe one completed call after the gateway report has passed validation. */
export type EffectObservedData = z.infer<typeof effectObservedDataSchema>;
