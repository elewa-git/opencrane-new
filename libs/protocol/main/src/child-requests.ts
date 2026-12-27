/** @file Check messages for starting, following and retrying a side conversation. */
import { z } from 'zod';
import { chatIdSchema } from '@opencrane/events-conversations/ids';
import {
  childRequestedDataSchema,
  childStartFailedDataSchema,
} from '@opencrane/events-conversations-children/request';

/** Ask for a review of one source message, assistant, audience and spending allowance. */
export const childReviewInputSchema = z.strictObject({
  requestId: chatIdSchema, sourceMessageId: chatIdSchema, assistantId: chatIdSchema,
  participantIds: z.array(chatIdSchema).min(1).max(97),
  allowanceBoundCents: childRequestedDataSchema.shape.allowanceBoundCents.default(1000),
});

/** Return the original references and signed review when confirming the start. */
export const childStartInputSchema = z.strictObject({
  requestId: chatIdSchema, sourceMessageId: chatIdSchema, review: z.string().max(128_000),
});

/** Confirm the payer, explicit allowance and signed review returned for this audience. */
export const childReviewResponseSchema = childReviewInputSchema.extend({
  allowanceBoundCents: childRequestedDataSchema.shape.allowanceBoundCents,
  payingGroupId: childRequestedDataSchema.shape.payingGroupId,
  review: childStartInputSchema.shape.review.min(1),
  expiresAt: z.int().positive(),
});

/** Only this conflict tells the member to request a new review after an access change. */
export const staleChildReviewSchema = z.object({ status: z.literal('review_stale') });

/** Describe only what the requester may see about a side conversation. */
export const ChildRequestState = {
  /** No matching request is visible. A lost reply may still have reached the server. */
  Unconfirmed: 'unknown',
  /** Server recorded why the assistant could not start. */
  Failed: 'failed',
  /** Server accepted the request. The conversation may still be waiting for creation. */
  Queued: 'queued',
} as const;

/** Keep hidden starts anonymous and identify the failure a member can retry. */
export const childRequestStatusSchema = z.union([
  z.strictObject({ state: z.literal(ChildRequestState.Unconfirmed) }),
  z.strictObject({ state: z.literal(ChildRequestState.Failed), requestId: chatIdSchema,
    stage: childStartFailedDataSchema.shape.stage, reason: childStartFailedDataSchema.shape.reason,
    attempt: childStartFailedDataSchema.shape.attempt, failureEventId: chatIdSchema }),
  z.strictObject({ state: z.literal(ChildRequestState.Queued), requestId: chatIdSchema,
    childConversationId: chatIdSchema.optional() }),
]);

/** Retry a saved failure without replacing the approved choices. */
export const childRetryInputSchema = z.strictObject({
  retryId: chatIdSchema, failureEventId: chatIdSchema,
});
