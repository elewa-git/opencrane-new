import { z } from 'zod';
import { memberBudgetSchema } from '@opencrane/protocol-models-budgets/member';
import { chatContextSchema } from './chat.ts';

export const chatContextSubscribeSchema = z.object({
  type: z.literal('subscribe'), topic: z.literal('chat-context'), budget: z.literal(true).optional(),
}).strict();

export const chatContextMessageSchema = z.object({
  type: z.literal('context'), topic: z.literal('chat-context'), data: chatContextSchema,
  budget: memberBudgetSchema.optional(),
}).strict();
