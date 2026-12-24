/** @file Check a computer's notification that one approval is waiting for a decision. */
import { z } from 'zod';

import { toolApprovalRequestedDataSchema } from '@opencrane/events';

import { originalCallStatusSchema } from './original-call.ts';

const maximumIdLength = 200;
const request = toolApprovalRequestedDataSchema.shape;
const approvalId = originalCallStatusSchema.shape.approvalId;

/** Admit only the original approval, chat and turn sent by the computer. */
const waitingSchema = z.strictObject({
  type: z.literal('approval_waiting'),
  approvalId,
  conversationId: request.conversationId.max(maximumIdLength),
  turnId: request.turnId.max(maximumIdLength),
});

export { waitingSchema };
