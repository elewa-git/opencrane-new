/** @file Check the offer a member accepted and the reason a personal ChatGPT turn could not run. */
import { z } from 'zod';

import { chatIdSchema } from '@opencrane/events-conversations/ids';

/** Explain why a particular turn could not continue on the personal ChatGPT plan. */
export const chatGptPlanRefusalSchema = z.strictObject({
  conversationId: chatIdSchema,
  turnId: chatIdSchema,
  reason: z.enum(['usage_limit', 'rate_limited', 'usage_unavailable', 'uncertain']),
});
/** Describe the refusal a member sees for one turn on a personal plan. */
export type ChatGptPlanRefusal = z.infer<typeof chatGptPlanRefusalSchema>;
/** Check the identifier that ties the member’s choice to the offer they saw. */
export const chatGptPlanOfferIdSchema = z.string().regex(/^[0-9a-f]{64}$/u);
