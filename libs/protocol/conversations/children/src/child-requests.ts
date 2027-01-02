/** @file Check messages for starting, following and retrying a side conversation. */
import { z } from 'zod';
import { chatIdSchema } from '@opencrane/events-conversations/ids';
import {
  childRequestedDataSchema,
  childStartFailedDataSchema,
} from '@opencrane/events-conversations-children/request';
import { maximumInitialParticipants } from '@opencrane/events-conversations-membership/groups';

/** Apply this amount only when the initial request omits an allowance. */
const defaultAllowanceCents = 1_000;
/** Limit the signed review before Server reads its contents. */
const maximumReviewLength = 128_000;

const audience = z.array(chatIdSchema);
const nonEmptyAudience = audience.min(1);
const participantIds = nonEmptyAudience.max(maximumInitialParticipants);
const allowance = childRequestedDataSchema.shape.allowanceBoundCents;
const reviewText = z.string();
const signedReview = reviewText.max(maximumReviewLength);
const expiry = z.int();

/** Ask for a review of one source message, assistant, audience and spending allowance. */
export const childReviewInputSchema = z.strictObject({
  requestId: chatIdSchema,
  sourceMessageId: chatIdSchema,
  assistantId: chatIdSchema,
  participantIds,
  allowanceBoundCents: allowance.default(defaultAllowanceCents),
});

/** Return the original references and signed review when confirming the start. */
export const childStartInputSchema = z.strictObject({
  requestId: chatIdSchema,
  sourceMessageId: chatIdSchema,
  review: signedReview,
});

/** Confirm the payer, explicit allowance and signed review returned for this audience. */
export const childReviewResponseSchema = childReviewInputSchema.extend({
  allowanceBoundCents: allowance,
  payingGroupId: childRequestedDataSchema.shape.payingGroupId,
  review: signedReview.min(1),
  expiresAt: expiry.positive(),
});

/** Ask for a fresh review after a change to access, participants or the reviewed message. */
export const staleChildReview = 'review_stale';

/** Only this conflict tells the member to request a new review after an access change. */
export const staleChildReviewSchema = z.object({ status: z.literal(staleChildReview) });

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
