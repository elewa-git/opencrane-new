/** @file Check the people and groups a member can choose and requests to change who is in a chat. */
import { z } from 'zod';

import { chatIdSchema } from '@opencrane/events-conversations/ids';

/** Check a page of colleagues a member can select for a conversation. */
export const chatColleaguesSchema = z.object({
  rows: z.array(z.object({ memberId: z.string(), displayName: z.string().nullable() }).strict()),
  next: z.string().nullable(),
}).strict();
/** Check the groups a member can select and the next page reference. */
export const chatGroupsSchema = z.object({
  rows: z.array(z.object({ groupId: z.string(), name: z.string() }).strict()),
  next: z.string().nullable(),
}).strict();
/** Check which members belonged to a group at the recorded position. */
export const chatGroupSnapshotSchema = z.object({
  groupId: z.string(), name: z.string(), position: z.int().nonnegative(),
  members: chatColleaguesSchema.shape.rows,
}).strict();

/** Check a request to add or remove a participant or leave the conversation. */
export const chatParticipantCommandSchema = z.union([
  z.strictObject({ id: chatIdSchema, action: z.literal('add'),
    participantId: chatIdSchema, expectedAccessPosition: z.int().nonnegative(),
    historyReleaseAcknowledged: z.literal(true) }),
  z.strictObject({ id: chatIdSchema, action: z.enum(['add', 'remove']),
    participantId: chatIdSchema, expectedAccessPosition: z.int().nonnegative() }),
  z.strictObject({ id: chatIdSchema, action: z.literal('leave'),
    expectedAccessPosition: z.int().nonnegative() }),
]);
/** Read the current participants and whether the member may change or leave the group. */
export const chatParticipantsSchema = z.strictObject({
  rows: z.array(z.strictObject({ memberId: chatIdSchema, displayName: z.string().nullable() })),
  joinPosition: z.int().positive(), accessPosition: z.int().positive(),
  canManage: z.boolean(), canLeave: z.boolean(),
});
