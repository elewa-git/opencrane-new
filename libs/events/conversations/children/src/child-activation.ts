/** @file Check that the first saved child input follows the request and creation records. */
import { z } from 'zod';
import { chatIdSchema } from '@opencrane/events-conversations/ids';
import { eventEnvelopeSchema } from '@opencrane/events-envelope';
import { event } from '@opencrane/events-definitions';

const activation = z.strictObject({
  conversationId: chatIdSchema, parentConversationId: chatIdSchema, requestId: chatIdSchema,
  intentEventId: chatIdSchema, intentPosition: z.int().positive(),
  creationEventId: chatIdSchema, creationPosition: z.int().positive(),
  firstInputId: chatIdSchema, firstInputPosition: z.int().positive(),
  requestedBy: chatIdSchema, assistantId: chatIdSchema, payingGroupId: chatIdSchema,
  attempt: z.int().min(1).max(3),
});
/** Require distinct conversations and three strictly increasing event positions. */
function ordered(data: z.infer<typeof activation>) {
  return data.parentConversationId !== data.conversationId &&
    data.intentPosition < data.creationPosition && data.creationPosition < data.firstInputPosition;
}
/** Check the references a worker needs before it can start this child turn. */
export const childActivatedDataSchema = activation.refine(ordered);
const envelope = eventEnvelopeSchema(childActivatedDataSchema);
/** Accept only a Server command for the requesting member on the child stream. */
function validWriter(saved: z.infer<typeof envelope>) {
  return saved.type === 'conversation.child_activated' &&
    saved.subject === `conversation-${saved.data.conversationId}` &&
    saved.source === 'opencrane-server' && saved.report === undefined &&
    saved.commandId === saved.id && saved.principal?.kind === 'human' &&
    saved.principal.id === saved.data.requestedBy;
}
/** Check the saved activation and its writer before replay. */
export const childActivatedEventSchema = envelope.refine(validWriter);
const example = { conversationId: 'child', parentConversationId: 'parent', requestId: 'request',
  intentEventId: 'intent', intentPosition: 3, creationEventId: 'creation', creationPosition: 4,
  firstInputId: 'input', firstInputPosition: 5, requestedBy: 'alice',
  assistantId: 'assistant', payingGroupId: 'payer', attempt: 1 };
/** Register the held turn after Server has checked the first child input. */
export const childActivatedEvent = event('conversation.child_activated', 'conversation',
  'The server checked the saved first child input; execution remains held.',
  childActivatedDataSchema, example);
