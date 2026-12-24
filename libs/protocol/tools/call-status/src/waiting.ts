/** @file Check a computer's notification that one approval is waiting for a decision. */
import { z } from 'zod';

import { toolApprovalRequestedDataSchema } from '@opencrane/events/data';

import { originalCallStatusSchema } from './original-call.ts';

/** Identify the messages exchanged while a computer waits for a tool decision. */
export const ApprovalFrame = {
  /** A computer is waiting for the outcome of the original request. */
  Waiting: 'approval_waiting',
  /** Server has checked the saved decision and can tell the computer the outcome. */
  Settled: 'approval_settled',
  /** Server asks the original computer whether it still has the call. */
  Read: 'retained_call_read',
  /** The computer replies to one read without sending the tool arguments. */
  Reply: 'retained_call_status',
} as const;

const maximumIdLength = 200;
const request = toolApprovalRequestedDataSchema.shape;
const approvalId = originalCallStatusSchema.shape.approvalId;

/** Admit only the original approval, chat and turn sent by the computer. */
const waitingSchema = z.strictObject({
  type: z.literal(ApprovalFrame.Waiting),
  approvalId,
  conversationId: request.conversationId.max(maximumIdLength),
  turnId: request.turnId.max(maximumIdLength),
});

export { waitingSchema };
