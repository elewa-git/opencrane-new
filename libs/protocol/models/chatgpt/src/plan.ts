/** @file Check the offer a member accepted and the reason a personal ChatGPT turn could not run. */
import { z } from 'zod';

import { chatIdSchema } from '@opencrane/events-conversations/ids';

/** Retain the refusal names already used in the account and turn replies. */
const planRefusal = {
  /** The account has reached its usage limit. */
  usage_limit: 'usage_limit',
  /** The provider has asked this account to slow down. */
  rate_limited: 'rate_limited',
  /** The provider could not report the account’s current usage. */
  usage_unavailable: 'usage_unavailable',
  /** The outcome of the request could not be confirmed. */
  uncertain: 'uncertain',
} as const;

/** Explain why a particular turn could not continue on the personal ChatGPT plan. */
export const chatGptPlanRefusalSchema = z.strictObject({
  conversationId: chatIdSchema,
  turnId: chatIdSchema,
  reason: z.enum(planRefusal),
});

const offerId = z.string();
const offerDigest = /^[0-9a-f]{64}$/u;

/** Check the identifier that ties the member’s choice to the offer they saw. */
export const chatGptPlanOfferIdSchema = offerId.regex(offerDigest);
