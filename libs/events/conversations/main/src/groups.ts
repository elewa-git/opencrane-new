/** @file Check who belongs to a group conversation when creating or replaying it. */
import { z } from 'zod';

import { chatIdSchema, conversationId } from './ids.ts';

/** Require two different participants, including the creator, after checking the list length. */
export function hasDirectParticipants(data: { createdBy: string; participantIds: string[] }) {
  const [first, second] = data.participantIds;
  return first !== second && data.participantIds.includes(data.createdBy);
}

/** Require each person once and include the person who created the chat. */
function hasGroupAudience(data: { createdBy: string; participantIds: string[] }) {
  const distinct = new Set(data.participantIds);
  return distinct.size === data.participantIds.length && distinct.has(data.createdBy);
}
/** Require the group and its recorded position together. */
function hasPairedSnapshot(data: {
  groupId?: string | undefined; groupSnapshotPosition?: number | undefined;
}) {
  return (data.groupId === undefined) === (data.groupSnapshotPosition === undefined);
}
const participants = z.array(chatIdSchema);
const minimumAudience = participants.min(2);
const boundedAudience = minimumAudience.max(100);
const snapshotPosition = z.int().nonnegative();
const groupData = z.strictObject({
  conversationId, createdBy: chatIdSchema, mode: z.literal('group'),
  participantIds: boundedAudience, groupId: chatIdSchema.optional(),
  groupSnapshotPosition: snapshotPosition.optional(),
});
const groupAudience = groupData.refine(hasGroupAudience,
  'Require distinct participants including the creator');
/** Accept earlier conversations with up to 100 participants during replay. */
export const groupConversationSchema = groupAudience.refine(hasPairedSnapshot,
  'Require both group snapshot fields');

/** Reserve space for the other access records written alongside the participants. */
function fitsDefaultTupleWrite(data: { participantIds: string[] }) {
  // Leave three tuples for the creator, silo and event receipt in OpenFGA's 100-tuple write.
  return data.participantIds.length <= 97;
}
// Keep older 100-person records readable. Restrict only new creation commands.
/** Limit a new group conversation to the people that fit in one OpenFGA write. */
export const groupConversationCommandSchema = groupConversationSchema.refine(fitsDefaultTupleWrite,
  'Group conversations allow at most 97 people including the creator');
