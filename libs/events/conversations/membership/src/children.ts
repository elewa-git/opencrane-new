/** @file Check how a shared child conversation relates to its parent and participants. */
import { z } from 'zod';

import { maximumInitialParticipants } from './groups.ts';
import { chatIdSchema, conversationId } from '@opencrane/events-conversations/ids';
import { ConversationMode } from '@opencrane/events-conversations/modes';

/** Mark a conversation created from a message in a shared parent chat. */
export const sharedChildContext = 'shared_child';

/** Identify an explicit invitation to the child after the initial audience was recorded. */
export const explicitChildJoin = 'explicit_child';

const contextKind = z.literal(sharedChildContext);
const integer = z.int();
const position = integer.positive();
const parentJoin = z.strictObject({
  participantId: chatIdSchema,
  parentJoinEventId: chatIdSchema,
  parentJoinPosition: position,
});
const childOrigin = z.strictObject({
  parentConversationId: conversationId,
  sourceMessageId: chatIdSchema,
  sourcePosition: position,
  intentEventId: chatIdSchema,
  intentPosition: position,
  requestId: chatIdSchema,
  firstInputId: chatIdSchema,
});
const joins = z.array(parentJoin);
const nonEmptyJoins = joins.min(1);
const childData = z.strictObject({
  conversationId,
  mode: z.literal(ConversationMode.Assistant),
  contextKind,
  assistantId: chatIdSchema,
  payingGroupId: chatIdSchema,
  createdBy: chatIdSchema,
  origin: childOrigin,
  initialJoins: nonEmptyJoins.max(maximumInitialParticipants),
});

/** Require distinct earlier joins and a later request to start the child conversation. */
function hasValidChildReferences(data: z.infer<typeof childData>)
{
  const people = new Set<string>();
  for (const join of data.initialJoins) {
    if (people.has(join.participantId) || join.parentJoinPosition >= data.origin.sourcePosition) {
      return false;
    }
    people.add(join.participantId);
  }
  return people.has(data.createdBy)
    && data.origin.parentConversationId !== data.conversationId
    && data.origin.intentPosition > data.origin.sourcePosition;
}

/** Check the source message, request and initial audience of a shared child conversation. */
export const sharedChildConversationSchema = childData.refine(hasValidChildReferences,
  'Require distinct people including the creator and ordered parent references');

/** Record an explicit invitation after a review of the child conversation. */
export const childParticipantAddedSchema = z.strictObject({
  conversationId,
  participantId: chatIdSchema,
  addedBy: chatIdSchema,
  contextKind,
  joinKind: z.literal(explicitChildJoin),
  reviewPosition: position,
});

/** Identify the participant who left and the review that authorised removal. */
export const childParticipantRemovedSchema = z.strictObject({
  conversationId,
  participantId: chatIdSchema,
  removedBy: chatIdSchema,
  contextKind,
  reviewPosition: position,
});
