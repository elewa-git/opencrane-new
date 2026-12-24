/** @file Check the message text and reasoning summaries saved during a turn. */
import { z } from 'zod';
import { conversationProseSchema } from '@opencrane/events-conversations-prose';
import { id } from '@opencrane/events-fields';
import { messageContentTypeSchema, turnIdentityFields } from './fields.ts';

/** Check each saved piece of a reply and the final message used during replay. */
export const agentMessageCompletedDataSchema = z.strictObject({
  ...turnIdentityFields,
  messageId: id,
  utterance: conversationProseSchema,
  contentType: messageContentTypeSchema,
});

/** Retain the reasoning summary with the conversation it belongs to. */
export const agentReasoningSummarisedDataSchema = z.strictObject({
  ...turnIdentityFields,
  utterance: conversationProseSchema,
});
