import { z } from 'zod';
import { computerFrameSchema } from '@opencrane/conversations/computer-frame';

// Keep all returned fields so a privacy check can detect an unexpected disclosure.
const replyFields = z.object({
  id: z.string().optional(),
  sequence: z.number().optional(),
  context: z.json().optional(),
}).catchall(z.json());
export const assistantReply = computerFrameSchema.and(replyFields);
export type AssistantReply = z.output<typeof assistantReply>;
export const threadRequest = z.object({ threadId: z.string() });
const listedConversation = z.object({
  conversationId: z.string(),
  assistantKind: z.string().optional(),
}).catchall(z.json());
export const conversationList = z.object({ rows: z.array(listedConversation) });
