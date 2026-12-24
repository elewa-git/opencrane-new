import { conversationProseSchema } from '@opencrane/events-conversations-prose';
import { z } from 'zod';
import { digestSchema } from '@opencrane/events-fields';
import { fileUploadedDataSchema } from './file-events.ts';

// Retain readable message prose in the conversation event.
export const messagePostedDataSchema = z
  .object({
    conversationId: z.string().min(1),
    authorId: z.string().min(1),
    authorKind: z.enum(['human', 'agent', 'system']),
    utterance: conversationProseSchema,
    contentType: z.enum(['text', 'markdown']),
    attachmentIds: z.array(fileUploadedDataSchema.shape.fileId).max(100).optional(),
    executionMode: z.literal('memory_free').optional(),
    chatGptPlanRef: digestSchema.optional(),
  })
  .strict();

export type MessagePostedData = z.infer<typeof messagePostedDataSchema>;
