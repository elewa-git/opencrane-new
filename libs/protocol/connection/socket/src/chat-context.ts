/** @file Check live updates about the signed-in member’s assistant and optional budget. */
import { z } from 'zod';
import { memberBudgetSchema } from '@opencrane/protocol-models-budgets/member';
import { chatContextSchema } from '@opencrane/protocol/chat';

/** Request personal updates without naming another member or assistant. */
export const chatContextSubscribeSchema = z.object({
  type: z.literal('subscribe'), topic: z.literal('chat-context'), budget: z.literal(true).optional(),
}).strict();

/** Accept the member’s context with or without a budget summary. */
export const chatContextMessageSchema = z.object({
  type: z.literal('context'), topic: z.literal('chat-context'), data: chatContextSchema,
  budget: memberBudgetSchema.optional(),
}).strict();
