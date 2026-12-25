/** @file Check a tool approval when a member decides, it expires or a permit uses it. */
import { z } from 'zod';

import { id } from '@opencrane/events-fields';

/** Identify the records that can change a tool approval during replay. */
export const ApprovalEventType = {
  /** Save the exact request the member will review. */
  Requested: 'tool.approval_requested',
  /** Record acceptance or refusal by the requester. */
  Decided: 'approval.decided',
  /** Authorise another attempt after the gateway proved the call was never sent. */
  RetryRequested: 'approval.retry_requested',
  /** End an unanswered request when the time to decide has passed. */
  Expired: 'approval.expired',
  /** End permission after a turn, connection or access change. */
  Cancelled: 'approval.cancelled',
  /** Bind one authorised attempt to a permit. */
  Used: 'approval.used',
} as const;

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

/** Check the approval named by an expiry or a request to retry the same call. */
export const approvalExpiredDataSchema = z.object({ approvalId: id }).strict();

/** Require the permit that used the approval so it cannot be applied to another call. */
export const approvalUsedDataSchema = z.object({ approvalId: id, permitId: id }).strict();
