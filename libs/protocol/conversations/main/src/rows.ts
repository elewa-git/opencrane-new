/** @file Check each conversation before the browser adds it to the chat list. */
import { z } from 'zod';

import { hasDirectParticipants } from '@opencrane/events-conversations-membership/groups';
import { chatIdSchema } from '@opencrane/events-conversations/ids';

import {
  assistantKindSchema,
  conversationModeSchema,
  conversationStatusSchema,
} from './modes.ts';

/** Mark a conversation on a list that may also contain the member’s completed welcome. */
export const conversationRow = 'conversation';

const rowKind = z.literal(conversationRow);
const text = z.string();
const flag = z.boolean();
const integer = z.int();
const position = integer.nonnegative();
const conversationDisplay = {
  kind: rowKind.optional(),
  conversationId: text,
  createdBy: text,
  createdAt: text,
  title: text.optional(),
  status: conversationStatusSchema.optional(),
  joinEventId: chatIdSchema.optional(),
  archived: flag.optional(),
  archivePosition: position.optional(),
  throughPosition: position.optional(),
  throughEventId: text.optional(),
  canClose: flag.optional(),
};

const mode = conversationModeSchema.enum;
const assistantMode = z.literal(mode.Assistant);
const assistantRow = z.strictObject({
  ...conversationDisplay,
  assistantId: text,
  payingGroupId: text.optional(),
  assistantKind: assistantKindSchema.optional(),
  mode: assistantMode.default(mode.Assistant),
});

const participantIds = z.array(text);
const directChatSize = 2;
const directRow = z.strictObject({
  ...conversationDisplay,
  mode: z.literal(mode.Colleague),
  participantIds: participantIds.length(directChatSize),
});
const groupRow = z.strictObject({
  ...conversationDisplay,
  mode: z.literal(mode.Group),
  createdBy: text.optional(),
  participantIds,
  groupId: text.optional(),
  groupSnapshotPosition: position.optional(),
});

/** Check how the selected assistant or participants fit the saved conversation mode. */
export const chatConversationSchema = z.union([
  assistantRow,
  directRow.refine(hasDirectParticipants),
  groupRow,
]);
