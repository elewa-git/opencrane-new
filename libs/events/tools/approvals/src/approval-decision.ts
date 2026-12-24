/** @file Check a member's saved decision to approve or reject a tool call. */
import { z } from 'zod';

// approval.decided — a person decided a pending "Ask" tool call.
/** Validate the member, choice and optional reason on a pending tool approval. */
export const approvalDecidedDataSchema = z
  .object({
    approvalId: z.string().min(1),
    decision: z.enum(['approved', 'rejected']),
    decidedBy: z.string().min(1),
    reason: z.string().min(1).optional(),
  })
  .strict();

/** Keep the reviewed choice available for typed replay and test examples. */
export type ApprovalDecidedData = z.infer<typeof approvalDecidedDataSchema>;
