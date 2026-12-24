/** @file Check each conversation before the browser adds it to the chat list. */
import { z } from 'zod';

import { hasDirectParticipants } from '@opencrane/events-conversations/groups';
import { chatIdSchema } from '@opencrane/events-conversations/ids';

const conversationDisplay = {
  kind: z.literal('conversation').optional(),
  conversationId: z.string(), createdBy: z.string(), createdAt: z.string(),
  title: z.string().optional(),
  status: z.enum(['open', 'working', 'done', 'closed', 'failed', 'stopped', 'lost']).optional(),
  joinEventId: chatIdSchema.optional(), archived: z.boolean().optional(),
  archivePosition: z.int().nonnegative().optional(),
  throughPosition: z.int().nonnegative().optional(), throughEventId: chatIdSchema.optional(),
  canClose: z.boolean().optional(),
};
/** Check how the selected assistant or participants fit the saved conversation mode. */
export const chatConversationSchema = z.union([
  z.object({
    ...conversationDisplay, assistantId: z.string(), payingGroupId: z.string().optional(),
    assistantKind: z.enum(['personal', 'team']).optional(),
    mode: z.literal('agent_session').default('agent_session'),
  }).strict(),
  z.object({
    ...conversationDisplay, mode: z.literal('direct'),
    participantIds: z.array(z.string()).length(2),
  }).strict().refine(hasDirectParticipants),
  z.object({
    ...conversationDisplay, mode: z.literal('group'), createdBy: z.string().optional(),
    participantIds: z.array(z.string()),
    groupId: z.string().optional(), groupSnapshotPosition: z.int().nonnegative().optional(),
  }).strict(),
]);
