/** @file Check that the first saved child input follows the request and creation records. */
import { z } from 'zod';

import { chatIdSchema } from '@opencrane/events-conversations/ids';
import { event } from '@opencrane/events-definitions';
import { EventSource, PrincipalKind, eventEnvelopeSchema } from '@opencrane/events-envelope';
import type { EventInput } from '@opencrane/events-envelope/types';

/** Identify the saved confirmation that the child has its first input. */
export const childActivated = 'conversation.child_activated';

/** Limit child startup to an initial attempt and two retries. */
export const maximumStartAttempts = 3;

const integer = z.int();
const position = integer.positive();
const initialAttempt = 1;
const attempt = integer.min(initialAttempt);

/** Match a failure or activation to one of the permitted startup attempts. */
export const startAttemptSchema = attempt.max(maximumStartAttempts);

const activation = z.strictObject({
  conversationId: chatIdSchema,
  parentConversationId: chatIdSchema,
  requestId: chatIdSchema,
  intentEventId: chatIdSchema,
  intentPosition: position,
  creationEventId: chatIdSchema,
  creationPosition: position,
  firstInputId: chatIdSchema,
  firstInputPosition: position,
  requestedBy: chatIdSchema,
  assistantId: chatIdSchema,
  payingGroupId: chatIdSchema,
  attempt: startAttemptSchema,
});

/** Require distinct conversations and three strictly increasing event positions. */
function ordered(data: z.infer<typeof activation>)
{
  return data.parentConversationId !== data.conversationId &&
    data.intentPosition < data.creationPosition && data.creationPosition < data.firstInputPosition;
}

/** Check the references a worker needs before it can start this child turn. */
export const childActivatedDataSchema = activation.refine(ordered);

const envelope = eventEnvelopeSchema(childActivatedDataSchema);
type ConversationReference = Pick<z.infer<typeof activation>, 'conversationId'>;

/** Check the stream and Server command shared by child requests, retries and activation. */
export function isChildStartCommand(saved: EventInput<ConversationReference>, eventName: string)
{
  return saved.type === eventName &&
    saved.subject === `conversation-${saved.data.conversationId}` &&
    saved.source === EventSource.Server && saved.report === undefined &&
    saved.commandId === saved.id;
}

/** Accept only a Server command for the requesting member on the child stream. */
function validWriter(saved: z.infer<typeof envelope>)
{
  return isChildStartCommand(saved, childActivated) &&
    saved.principal?.kind === PrincipalKind.Human &&
    saved.principal.id === saved.data.requestedBy;
}

/** Check the saved activation and its writer before replay. */
export const childActivatedEventSchema = envelope.refine(validWriter);

const example = {
  conversationId: 'child',
  parentConversationId: 'parent',
  requestId: 'request',
  intentEventId: 'intent',
  intentPosition: 3,
  creationEventId: 'creation',
  creationPosition: 4,
  firstInputId: 'input',
  firstInputPosition: 5,
  requestedBy: 'alice',
  assistantId: 'assistant',
  payingGroupId: 'payer',
  attempt: initialAttempt,
};

/** Register the held turn after Server has checked the first child input. */
export const childActivatedEvent = event(
  childActivated,
  'conversation',
  'The server checked the saved first child input; execution remains held.',
  childActivatedDataSchema,
  example,
);
