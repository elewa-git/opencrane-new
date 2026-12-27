/** @file Check the outcome of a chat change and confirm a message after a lost reply. */
import { z } from 'zod';

import { WelcomeRefusal } from '@opencrane/protocol-agents-welcome/types';
import { appendStatusSchema, projectionProgressSchema }
  from '@opencrane/protocol-record-receipts/progress';

const sequence = z.int();
const progress = projectionProgressSchema.strict();

/** Read the saved chat command and whether content and access updates have caught up. */
export const chatChangeSchema = z.strictObject({
  status: appendStatusSchema,
  conversationId: z.string(),
  commandId: z.string(),
  type: z.string(),
  sequence: sequence.positive(),
  projection: progress,
});

const refused = 'refused';
const personalPlanRefused = 'personal_plan_refused';

/** Distinguish unfinished welcome setup from refusal of a personal plan request. */
export const chatMessageRefusalSchema = z.strictObject({
  status: z.literal(refused),
  reason: z.enum([WelcomeRefusal.Required, personalPlanRefused]),
});

const savedMessageFields = {
  status: chatChangeSchema.shape.status,
  commandId: chatChangeSchema.shape.commandId,
};

/** Confirm the original message after a lost response without depending on projection progress. */
export const savedChatMessageSchema = z.object(savedMessageFields);
