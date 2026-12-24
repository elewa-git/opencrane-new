/** @file Give Web the checked fields of a review without loading the validators. */

import type { z } from 'zod';

import type { effectDetailResponseSchema, effectStatusSchema } from './effects.ts';

/** Describe a call in the spending list without the details needed to submit a decision. */
export type EffectStatus = z.infer<typeof effectStatusSchema>;

/** Keep the checked call details and the token needed to send a decision together. */
export type EffectDetail = z.infer<typeof effectDetailResponseSchema>;
