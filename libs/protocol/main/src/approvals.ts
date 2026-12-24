import { z } from 'zod';
import { toolApprovalRequestedDataSchema } from '@opencrane/events';
import { approvalCancelReasonSchema } from '@opencrane/events-tools-approvals';
import { appendReceiptSchema } from '@opencrane/protocol-record-receipts';
const text = z.string().min(1).max(8000);
export const approvalReviewSchema = z.object({ action: text, tool: text, target: z.string().max(8000), data: text, destination: text, account: text, consequence: text }).strict();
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
export const approvalCardsSchema = z.array(approvalCardSchema);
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

export type ApprovalPage = z.infer<typeof approvalPageSchema>;
export type ApprovalDecision = z.infer<typeof approvalDecisionSchema>;
