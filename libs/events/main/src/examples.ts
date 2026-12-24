/** @file Check the fields saved when a person or service posts a message. */
import { z } from 'zod';
import { conversationProseSchema } from '@opencrane/events-conversations-prose';
import { digestSchema } from '@opencrane/events-fields';
import { recordIdSchema } from '@opencrane/events-fields/ids';

const maximumMessageAttachments = 100;
const attachmentIds = z.array(recordIdSchema);
const postedAttachments = attachmentIds.max(maximumMessageAttachments);

/** Check the author, readable text and optional file references before replaying a message. */
export const messagePostedDataSchema = z.strictObject({
  conversationId: z.string().min(1),
  authorId: z.string().min(1),
  authorKind: z.enum(['human', 'agent', 'system']),
  utterance: conversationProseSchema,
  contentType: z.enum(['text', 'markdown']),
  attachmentIds: postedAttachments.optional(),
  executionMode: z.literal('memory_free').optional(),
  chatGptPlanRef: digestSchema.optional(),
});

/** Describe the saved message that readers can use after validation. */
export type MessagePostedData = z.infer<typeof messagePostedDataSchema>;
