/** @file Check the message text and reasoning summaries saved during a turn. */
import { z } from 'zod';
import { conversationProseSchema } from '@opencrane/events-conversations-prose';
import { id } from '@opencrane/events-fields';

/** Check each saved piece of a reply and the final message used during replay. */
export const agentMessageCompletedDataSchema = z
  .object({
    conversationId: id,
    turnId: id,
    messageId: id,
    utterance: conversationProseSchema,
    contentType: z.enum(['text', 'markdown']),
  })
  .strict();

/** Retain the reasoning summary with the conversation it belongs to. */
export const agentReasoningSummarisedDataSchema = z
  .object({ conversationId: id, turnId: id, utterance: conversationProseSchema })
  .strict();
