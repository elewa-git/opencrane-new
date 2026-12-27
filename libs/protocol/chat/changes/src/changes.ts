/** @file Check the outcome of a chat change and confirm a message after a lost reply. */
import { z } from 'zod';

import { WelcomeRefusal } from '@opencrane/protocol-agents-welcome/types';

/** Read the saved chat command and whether content and access updates have caught up. */
export const chatChangeSchema = z.object({
  status: z.literal('appended'), conversationId: z.string(), commandId: z.string(),
  type: z.string(), sequence: z.int().positive(),
  projection: z.object({
    content: z.enum(['current', 'applying']), iam: z.enum(['current', 'applying']),
  }).strict(),
}).strict();

/** Distinguish unfinished welcome setup from refusal of a personal plan request. */
const messageRefusalSchema = z.strictObject({
  status: z.literal('refused'), reason: z.enum([WelcomeRefusal.Required, 'personal_plan_refused']),
});

export { messageRefusalSchema as chatMessageRefusalSchema };

const savedMessageFields = {
  status: chatChangeSchema.shape.status,
  commandId: chatChangeSchema.shape.commandId,
};

/** Confirm the original message after a lost response without depending on projection progress. */
export const savedChatMessageSchema = z.object(savedMessageFields);
