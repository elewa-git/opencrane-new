/** @file Check live updates about the signed-in member’s assistant and optional budget. */
import { z } from 'zod';
import { memberBudgetSchema } from '@opencrane/protocol-models-budgets/member';
import { chatContextSchema } from '@opencrane/protocol-chat-context';

/** Keep the personal subscription and update names identical on Web and Server. */
export const ContextMessage = {
  /** Ask to receive changes about the signed-in member. */
  Subscribe: 'subscribe',
  /** Identify the member’s assistant and optional budget. */
  Topic: 'chat-context',
  /** Send a replacement for the last context shown in the browser. */
  Update: 'context',
} as const;

const topic = z.literal(ContextMessage.Topic);
const requestedBudget = z.literal(true);
const subscription = z.object({
  type: z.literal(ContextMessage.Subscribe),
  topic,
  budget: requestedBudget.optional(),
});

/** Request personal updates without naming another member or assistant. */
export const chatContextSubscribeSchema = subscription.strict();

const update = z.object({
  type: z.literal(ContextMessage.Update),
  topic,
  data: chatContextSchema,
  budget: memberBudgetSchema.optional(),
});

/** Accept the member’s context with or without a budget summary. */
export const chatContextMessageSchema = update.strict();
