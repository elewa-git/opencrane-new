/** @file Check the review shown for a tool call and the decision returned by a member. */

import { z } from 'zod';

import { toolApprovalRequestedDataSchema } from '@opencrane/events-tools-approval-requests';
import { approvalCancelReasonSchema } from '@opencrane/events-tools-approvals';
import { ApprovalChoice } from '@opencrane/events-tools-approvals/decision';
import { ApprovalSettlement } from '@opencrane/protocol-tools-call-status/frames';
import { appendReceiptSchema } from '@opencrane/protocol-record-receipts';

/** Keep a retry distinct from a new decision on an unanswered request. */
const ApprovalAction = {
  ...ApprovalChoice,
  /** Ask to repeat the same call after the gateway proved it was never sent. */
  Retry: ApprovalSettlement.Retry,
} as const;

/** Describe the latest saved evidence independently of the actions a reader may take. */
const ApprovalState = {
  /** The requester can review the call before it proceeds. */
  Requested: 'requested',
  /** The requester consented and the call still needs a valid permit. */
  Approved: ApprovalSettlement.Approved,
  /** The requester refused this call. */
  Denied: ApprovalSettlement.Denied,
  /** The time allowed for a decision has passed. */
  Expired: ApprovalSettlement.Expired,
  /** A change to the turn or access ended this request. */
  Cancelled: ApprovalSettlement.Cancelled,
  /** A permit was used but the final result cannot be established from this card. */
  OutcomeUnknown: ApprovalSettlement.OutcomeUnknown,
} as const;

const maximumReviewCharacters = 8_000;
const text = z.string();
const requiredText = text.min(1);
const reviewText = requiredText.max(maximumReviewCharacters);
const target = text.max(maximumReviewCharacters);

/** Keep an empty target visible so a member can refuse a request with missing details. */
export const approvalReviewSchema = z.strictObject({
  action: reviewText,
  tool: reviewText,
  target,
  data: reviewText,
  destination: reviewText,
  account: reviewText,
  consequence: reviewText,
});

const instant = z.iso.datetime();
const optionalInstant = instant.optional();
const flag = z.boolean();
const optionalFlag = flag.optional();
const sequence = z.int();
const personalChoice = z.strictObject({
  serverId: text,
  sequence: sequence.nonnegative(),
  canAllowAlways: flag,
});
const permitUse = z.strictObject({ permitId: text, usedAt: instant });
const uses = z.array(permitUse);
const missingFields = z.array(reviewText);

/** Keep action permissions separate from the saved outcome of a call. */
const approvalCardSchema = z.strictObject({
  approvalId: text,
  conversationId: text,
  turnId: text.optional(),
  requesterId: text,
  expiresAt: text,
  requestedAt: optionalInstant,
  decidedAt: optionalInstant,
  usedAt: optionalInstant,
  endedAt: optionalInstant,
  cancelReason: approvalCancelReasonSchema.optional(),
  uses: uses.optional(),
  state: z.enum(Object.values(ApprovalState)),
  toolReplied: optionalFlag,
  personalChoice: personalChoice.optional(),
  missingFields: missingFields.optional(),
  canRetry: optionalFlag,
  canApprove: optionalFlag,
  canDeny: optionalFlag,
  stepUp: flag,
  canDecide: flag,
  review: approvalReviewSchema,
});

/** Check every card before Web replaces the reviews for this conversation. */
export const approvalCardsSchema = z.array(approvalCardSchema);

/** Keep the cards and the token issued for their conversation together. */
export const approvalPageSchema = z.object({
  cards: approvalCardsSchema,
  csrf: text,
});

/** Use the same digest as the reviewed tool request. Server checks who can decide. */
export const approvalDecisionSchema = z.strictObject({
  approvalId: toolApprovalRequestedDataSchema.shape.reviewDigest,
  decision: z.enum(Object.values(ApprovalAction)),
});

/** Ask the member to sign in again before approving a sensitive action. */
export const approvalStepUpRequired = 'step_up_required';

/** Server returns only the append status for a decision on a single tool call. */
export const approvalDecisionReceiptSchema = appendReceiptSchema.pick({ status: true });
