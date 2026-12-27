/** @file Describe a refusal to run a chat turn on a member’s personal ChatGPT plan. */
import type { z } from 'zod';

import type { chatGptPlanRefusalSchema } from './plan.ts';

/** Describe the refusal a member sees for one turn on a personal plan. */
export type ChatGptPlanRefusal = z.infer<typeof chatGptPlanRefusalSchema>;
