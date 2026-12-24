/** @file Check a member's saved decision to approve or reject a tool call. */
import { z } from 'zod';

import { id } from '@opencrane/events-fields';

/** Name the two choices a member can record for a pending tool approval. */
export const ApprovalChoice = {
  /** Accept this request, subject to the remaining access and dispatch checks. */
  Approved: 'approved',
  /** Refuse this request so the caller cannot use the pending approval. */
  Rejected: 'rejected',
} as const;

const text = z.string();
const explanation = text.min(1);

/** Validate the member, choice and optional reason on a pending tool approval. */
export const approvalDecidedDataSchema = z.strictObject({
  approvalId: id,
  decision: z.enum(ApprovalChoice),
  decidedBy: id,
  reason: explanation.optional(),
});
