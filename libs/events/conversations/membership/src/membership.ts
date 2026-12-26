/** @file Check creation, participation and closure records before replaying a conversation. */
import { z } from 'zod';
import { id } from '@opencrane/events-fields';
import { ConversationMode } from '@opencrane/events-conversations/modes';
import {
  groupConversationSchema,
  hasDirectParticipants,
} from '@opencrane/events-conversations/groups';
import {
  sharedChildConversationSchema,
  childParticipantAddedSchema,
  childParticipantRemovedSchema,
} from '@opencrane/events-conversations/children';

const routinePreparationSchema = z.strictObject({
  routineId: id, occurrenceId: id, claimId: id,
  claimPosition: z.int().positive(), workerId: id,
});

const assistantMode = z.literal(ConversationMode.Assistant);
const assistantSession = z.strictObject({
  conversationId: id,
  assistantId: id,
  createdBy: id,
  mode: assistantMode.default(ConversationMode.Assistant),
  payingGroupId: id.optional(),
  routinePreparation: routinePreparationSchema.optional(),
});
const directChatSize = 2;
const participantList = z.array(id);
const directConversation = z.strictObject({
  conversationId: id,
  createdBy: id,
  mode: z.literal(ConversationMode.Colleague),
  participantIds: participantList.length(directChatSize),
});

/** Restore the mode of an earlier assistant session and require a mode for every human chat. */
export const conversationCreatedDataSchema = z.union([
  groupConversationSchema,
  sharedChildConversationSchema,
  assistantSession,
  directConversation.refine(hasDirectParticipants, 'Direct conversations require two distinct people'),
]);

type ConversationCreation = z.infer<typeof conversationCreatedDataSchema>;
/** List the original audience for an assistant session, child conversation or human chat. */
export function conversationParticipantIds(created: ConversationCreation): string[]
{
  if ('contextKind' in created) {
    type InitialJoin = (typeof created.initialJoins)[number];

    /** Return only the member identifier from the saved parent join. */
    function participantId(join: InitialJoin)
    {
      return join.participantId;
    }
    return created.initialJoins.map(participantId);
  }
  if (created.mode === ConversationMode.Assistant) {
    return [created.createdBy];
  }
  return created.participantIds;
}

/** Identify the member who joined and retain any review required for a shared child. */
export const participantAddedDataSchema = z.union([
  z.object({ conversationId: id, participantId: id, addedBy: id }).strict(),
  childParticipantAddedSchema,
]);

/** Identify the member who left and the person who recorded the removal. */
export const participantRemovedDataSchema = z.union([
  z.object({ conversationId: id, participantId: id, removedBy: id }).strict(),
  childParticipantRemovedSchema,
]);

/** Keep the conversation and the member who closed it together. */
export const conversationClosedDataSchema = z
  .object({ conversationId: id, closedBy: id })
  .strict();
