/** @file Check the review shown for a tool call and the decision returned by a member. */

import { z } from 'zod';
import { toolApprovalRequestedDataSchema } from '@opencrane/events';
import { approvalCancelReasonSchema } from '@opencrane/events-tools-approvals';
import { appendReceiptSchema } from '@opencrane/protocol-record-receipts';

/** Limit each review field so a saved card can be displayed in full. */
const text = z.string().min(1).max(8000);
/** Check what the member will send, where it will go and which account the tool will use. */
export const approvalReviewSchema = z.object({ action: text, tool: text, target: z.string().max(8000), data: text, destination: text, account: text, consequence: text }).strict();
/** Keep action permissions separate from the saved outcome of a call. */
const approvalCardSchema = z.object({
  approvalId: z.string(), conversationId: z.string(), turnId: z.string().optional(),
  requesterId: z.string(), expiresAt: z.string(),
  requestedAt: z.iso.datetime().optional(), decidedAt: z.iso.datetime().optional(),
  usedAt: z.iso.datetime().optional(), endedAt: z.iso.datetime().optional(),
  cancelReason: approvalCancelReasonSchema.optional(),
  uses: z.array(z.strictObject({ permitId: z.string(), usedAt: z.iso.datetime() })).optional(),
  state: z.enum(['requested', 'approved', 'denied', 'expired', 'cancelled', 'outcome_unknown']),
  toolReplied: z.boolean().optional(),
  personalChoice: z.strictObject({ serverId: z.string(), sequence: z.int().nonnegative(),
    canAllowAlways: z.boolean() }).optional(),
  missingFields: z.array(text).optional(),
  canRetry: z.boolean().optional(), canApprove: z.boolean().optional(), canDeny: z.boolean().optional(),
  stepUp: z.boolean(), canDecide: z.boolean(), review: approvalReviewSchema,
}).strict();
/** Check every card before Web replaces the reviews for this conversation. */
export const approvalCardsSchema = z.array(approvalCardSchema);
/** Describe a request and the actions available to the person reading it. */
export type ApprovalCard = z.infer<typeof approvalCardSchema>;

/** Keep the cards and the token issued for their conversation together. */
export const approvalPageSchema = z.object({
  cards: approvalCardsSchema,
  csrf: z.string(),
});

/** Use the same digest as the reviewed tool request. Server checks who can decide. */
export const approvalDecisionSchema = z.strictObject({
  approvalId: toolApprovalRequestedDataSchema.shape.reviewDigest,
  decision: z.enum(['approved', 'rejected', 'retry']),
});

/** Server returns only the append status for a decision on a single tool call. */
export const approvalDecisionReceiptSchema = appendReceiptSchema.pick({ status: true });

/** Keep a checked set of cards with the token needed to submit a decision. */
export type ApprovalPage = z.infer<typeof approvalPageSchema>;
/** Identify the exact request the member approved, refused or asked to retry. */
export type ApprovalDecision = z.infer<typeof approvalDecisionSchema>;
