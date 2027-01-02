/** @file Check who belongs to a conversation when creating or replaying it. */
import { z } from 'zod';

import { chatIdSchema, conversationId } from '@opencrane/events-conversations/ids';
import { ConversationMode } from '@opencrane/events-conversations/modes';

/** Require the creator and at least one other member in a group chat. */
export const minimumGroupSize = 2;
const maximumRecordedGroupSize = 100;

/** Leave room for the creator, silo and event receipt in one 100-entry OpenFGA write. */
export const maximumInitialParticipants = 97;

const participants = z.array(chatIdSchema);
const minimumAudience = participants.min(minimumGroupSize);
const boundedAudience = minimumAudience.max(maximumRecordedGroupSize);
const integer = z.int();
const snapshotPosition = integer.nonnegative();
const groupData = z.strictObject({
  conversationId,
  createdBy: chatIdSchema,
  mode: z.literal(ConversationMode.Group),
  participantIds: boundedAudience,
  groupId: chatIdSchema.optional(),
  groupSnapshotPosition: snapshotPosition.optional(),
});

type Group = z.output<typeof groupData>;
type Audience = {
  createdBy: Group['createdBy'];
  participantIds: Group['participantIds'];
};

/** Require two different participants, including the creator, after checking the list length. */
export function hasDirectParticipants(data: Audience)
{
  const [first, second] = data.participantIds;
  return first !== second && data.participantIds.includes(data.createdBy);
}

/** Require each person once and include the person who created the chat. */
function hasGroupAudience(data: Audience)
{
  const distinct = new Set(data.participantIds);
  return distinct.size === data.participantIds.length && distinct.has(data.createdBy);
}

/** Require the group and its recorded position together. */
function hasPairedSnapshot(data: Group)
{
  return (data.groupId === undefined) === (data.groupSnapshotPosition === undefined);
}

const groupAudience = groupData.refine(hasGroupAudience,
  'Require distinct participants including the creator');

/** Accept earlier conversations with up to 100 participants during replay. */
export const groupConversationSchema = groupAudience.refine(hasPairedSnapshot,
  'Require both group snapshot fields');

/** Reserve space for the other access records written alongside the participants. */
function fitsDefaultTupleWrite(data: Group)
{
  return data.participantIds.length <= maximumInitialParticipants;
}

/** Limit a new group conversation to the people that fit in one OpenFGA write. */
export const groupConversationCommandSchema = groupConversationSchema.refine(fitsDefaultTupleWrite,
  'Group conversations allow at most 97 people including the creator');
