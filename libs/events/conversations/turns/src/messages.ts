/** @file Check posted messages, assistant replies and reasoning summaries in a conversation. */
import { z } from 'zod';
import { conversationProseSchema } from '@opencrane/events-conversations-prose';
import { principalSchema } from '@opencrane/events-envelope';
import { digestSchema, id } from '@opencrane/events-fields';
import { recordIdSchema } from '@opencrane/events-fields/ids';
import { messageContentTypeSchema, TurnExecutionMode, turnIdentityFields } from './fields.ts';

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

/** Limit file references on one posted message, including the request that creates it. */
export const maximumMessageAttachments = 100;
const attachmentIds = z.array(recordIdSchema);
const postedAttachments = attachmentIds.max(maximumMessageAttachments);
const memoryFree = z.literal(TurnExecutionMode.MemoryFree);

/** Check the author, readable text and optional file references before replaying a message. */
export const messagePostedDataSchema = z.strictObject({
  conversationId: id,
  authorId: id,
  authorKind: principalSchema.shape.kind,
  utterance: conversationProseSchema,
  contentType: messageContentTypeSchema,
  attachmentIds: postedAttachments.optional(),
  executionMode: memoryFree.optional(),
  chatGptPlanRef: digestSchema.optional(),
});
