/** @file Check how a shared child conversation relates to its parent and participants. */
import { z } from 'zod';

import { chatIdSchema, conversationId } from './ids.ts';

const parentJoin = z.strictObject({
  participantId: chatIdSchema, parentJoinEventId: chatIdSchema,
  parentJoinPosition: z.int().positive(),
});
const childOrigin = z.strictObject({
  parentConversationId: conversationId, sourceMessageId: chatIdSchema,
  sourcePosition: z.int().positive(), intentEventId: chatIdSchema,
  intentPosition: z.int().positive(), requestId: chatIdSchema, firstInputId: chatIdSchema,
});
const childData = z.strictObject({
  conversationId, mode: z.literal('agent_session'), contextKind: z.literal('shared_child'),
  assistantId: chatIdSchema, payingGroupId: chatIdSchema, createdBy: chatIdSchema,
  origin: childOrigin, initialJoins: z.array(parentJoin).min(1).max(97),
});
/** Require distinct earlier joins and a later request to start the child conversation. */
function hasValidChildReferences(data: z.infer<typeof childData>) {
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
  conversationId, participantId: chatIdSchema, addedBy: chatIdSchema,
  contextKind: z.literal('shared_child'), joinKind: z.literal('explicit_child'),
  reviewPosition: z.int().positive(),
});
/** Identify the participant who left and the review that authorised removal. */
export const childParticipantRemovedSchema = z.strictObject({
  conversationId, participantId: chatIdSchema, removedBy: chatIdSchema,
  contextKind: z.literal('shared_child'), reviewPosition: z.int().positive(),
});
