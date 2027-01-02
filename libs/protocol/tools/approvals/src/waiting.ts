/** @file Check a computer's notification that one approval is waiting for a decision. */
import { z } from 'zod';

import { toolApprovalRequestedDataSchema } from '@opencrane/events-tools-approval-requests';

import { ApprovalFrame } from '@opencrane/protocol-tools-call-status/frames';
import { originalCallStatusSchema } from '@opencrane/protocol-tools-call-status';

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
