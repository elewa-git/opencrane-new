/** @file Check the people and groups a member can choose and requests to change who is in a chat. */
import { z } from 'zod';

import { chatIdSchema } from '@opencrane/events-conversations/ids';

const text = z.string();
const nullableText = text.nullable();
const colleague = z.strictObject({ memberId: text, displayName: nullableText });
const group = z.strictObject({ groupId: text, name: text });
const position = z.int();
const expectedPosition = position.nonnegative();
const savedPosition = position.positive();

/** Check a page of colleagues a member can select for a conversation. */
export const chatColleaguesSchema = z.strictObject({
  rows: z.array(colleague),
  next: nullableText,
});

/** Check the groups a member can select and the next page reference. */
export const chatGroupsSchema = z.strictObject({
  rows: z.array(group),
  next: nullableText,
});

/** Check which members belonged to a group at the recorded position. */
export const chatGroupSnapshotSchema = z.strictObject({
  groupId: text,
  name: text,
  position: expectedPosition,
  members: chatColleaguesSchema.shape.rows,
});

/** Distinguish a change to a colleague’s access from leaving the conversation yourself. */
export const participantAction = {
  /** Invite a colleague into the conversation. */
  Add: 'add',
  /** End a colleague’s access. */
  Remove: 'remove',
  /** End the current member’s own access. */
  Leave: 'leave',
} as const;

const inviteWithHistory = z.strictObject({
  id: chatIdSchema,
  action: z.literal(participantAction.Add),
  participantId: chatIdSchema,
  expectedAccessPosition: expectedPosition,
  historyReleaseAcknowledged: z.literal(true),
});
const changeParticipant = z.strictObject({
  id: chatIdSchema,
  action: z.enum([participantAction.Add, participantAction.Remove]),
  participantId: chatIdSchema,
  expectedAccessPosition: expectedPosition,
});
const leave = z.strictObject({
  id: chatIdSchema,
  action: z.literal(participantAction.Leave),
  expectedAccessPosition: expectedPosition,
});

/** Check a request to add or remove a participant or leave the conversation. */
export const chatParticipantCommandSchema = z.union([
  inviteWithHistory, changeParticipant, leave,
]);

const participant = z.strictObject({ memberId: chatIdSchema, displayName: nullableText });

/** Read the current participants and whether the member may change or leave the group. */
export const chatParticipantsSchema = z.strictObject({
  rows: z.array(participant),
  joinPosition: savedPosition,
  accessPosition: savedPosition,
  canManage: z.boolean(),
  canLeave: z.boolean(),
});
