/** @file Validate child conversation requests, failures and retries against the saved intent. */
import { childActivatedEvent, childActivatedEventSchema } from './child-activation.ts';
import { z } from 'zod';
import { budgetRootAllowanceSetDataSchema } from '@opencrane/events-budgets/roots';
import { chatIdSchema } from '@opencrane/events-conversations/ids';
import { sharedChildConversationSchema } from '@opencrane/events-conversations/children';
import { eventEnvelopeSchema } from '@opencrane/events-envelope';
import type { EventEnvelope } from '@opencrane/events-envelope/types';
import { event } from '@opencrane/events-definitions';

/** Identify a reviewed request saved before the first child message. */
export const childRequested = 'conversation.child_requested';

const fields = sharedChildConversationSchema.shape;
const request = z.strictObject({
  conversationId: fields.conversationId, sourceMessageId: chatIdSchema,
  sourcePosition: z.int().positive(), requestId: chatIdSchema,
  childConversationId: fields.conversationId, firstInputId: chatIdSchema,
  createdBy: chatIdSchema, assistantId: chatIdSchema, payingGroupId: chatIdSchema,
  allowanceBoundCents: budgetRootAllowanceSetDataSchema.shape.allowanceCents,
  initialJoins: fields.initialJoins,
});
/** Check distinct chats and earlier joins for every participant, including the requester. */
function validReferences(data: z.infer<typeof request>) {
  const people = new Set<string>();
  for (const join of data.initialJoins) {
    if (people.has(join.participantId) || join.parentJoinPosition >= data.sourcePosition) {
      return false;
    }
    people.add(join.participantId);
  }
  return people.has(data.createdBy) && data.childConversationId !== data.conversationId;
}
/** Check the shared conversation choices before accepting a request. */
export const childRequestedDataSchema = request.refine(validReferences);
const envelope = eventEnvelopeSchema(childRequestedDataSchema);
/** Accept a request only from the Server on behalf of the member who created it. */
function validWriter(saved: z.infer<typeof envelope>) {
  return saved.type === childRequested &&
    saved.subject === `conversation-${saved.data.conversationId}` &&
    saved.source === 'opencrane-server' && saved.report === undefined &&
    saved.commandId === saved.id && saved.principal?.kind === 'human' &&
    saved.principal.id === saved.data.createdBy;
}
/** Match the request to the member and parent conversation that issued it. */
export const childRequestedEventSchema = envelope.refine(validWriter);
const example: z.infer<typeof childRequestedDataSchema> = { conversationId: 'parent', sourceMessageId: 'source',
  sourcePosition: 2, requestId: 'request', childConversationId: 'child', firstInputId: 'input',
  createdBy: 'alice', assistantId: 'assistant', payingGroupId: 'team', allowanceBoundCents: 1000,
  initialJoins: [{ participantId: 'alice', parentJoinEventId: 'join', parentJoinPosition: 1 }] };
const childRequestEvent = event(childRequested, 'conversation',
  'The server saved a reviewed child request without copying source text.',
  childRequestedDataSchema, example);

/** Identify the stage and reason that prevented this attempt from starting. */
export const childStartFailedDataSchema = z.strictObject({
  conversationId: chatIdSchema, requestId: chatIdSchema, childConversationId: chatIdSchema,
  intentEventId: chatIdSchema, attempt: z.int().min(1).max(3),
  stage: z.enum(['create', 'first_input', 'activation']),
  reason: z.enum(['access_refused', 'conversation_closed', 'record_changed']),
});
const failedEnvelope = eventEnvelopeSchema(childStartFailedDataSchema);
/** Allow only Server to record a failed attempt on the parent stream. */
function validFailureWriter(saved: z.infer<typeof failedEnvelope>) {
  return saved.type === 'conversation.child_start_failed' &&
    saved.subject === `conversation-${saved.data.conversationId}` &&
    saved.source === 'opencrane-server' && saved.report === undefined &&
    saved.commandId === saved.id && saved.principal?.kind === 'system' &&
    saved.principal.id === 'opencrane-server';
}
/** Check both the failure fields and the authority of the service that saved them. */
export const childStartFailedEventSchema = failedEnvelope.refine(validFailureWriter);
const failureExample = { conversationId: 'parent', requestId: 'request',
  childConversationId: 'child', intentEventId: 'intent', attempt: 1,
  stage: 'create', reason: 'access_refused' } as const;
const childStartFailedEvent = event('conversation.child_start_failed', 'conversation',
  'The server saved a proven refusal before a child could start.',
  childStartFailedDataSchema, failureExample);

/** Tie a second or third attempt to the previous saved failure. */
export const childRetryRequestedDataSchema = z.strictObject({
  conversationId: chatIdSchema, requestId: chatIdSchema, retryId: chatIdSchema,
  failureEventId: chatIdSchema, attempt: z.int().min(2).max(3),
});
const retryEnvelope = eventEnvelopeSchema(childRetryRequestedDataSchema);
/** Require a human command through Server before accepting another attempt. */
function validRetryWriter(saved: z.infer<typeof retryEnvelope>) {
  return saved.type === 'conversation.child_retry_requested' &&
    saved.subject === `conversation-${saved.data.conversationId}` &&
    saved.source === 'opencrane-server' && saved.report === undefined &&
    saved.commandId === saved.id && saved.principal?.kind === 'human';
}
/** Check the member command and its reference to the failed attempt. */
export const childRetryRequestedEventSchema = retryEnvelope.refine(validRetryWriter);
const retryExample = { conversationId: 'parent', requestId: 'request', retryId: 'retry',
  failureEventId: 'failure', attempt: 2 };
const childRetryRequestedEvent = event('conversation.child_retry_requested', 'conversation',
  'The requester asked to resume a saved child failure with the original choices.',
  childRetryRequestedDataSchema, retryExample);

/** Register the initial request, failure, retry and activation in replay order. */
export const childRequestEvents = [
  childRequestEvent, childStartFailedEvent, childRetryRequestedEvent, childActivatedEvent,
];

/** Check that a side conversation request and its later results identify the right turn. */
export function validChildRequest(event: EventEnvelope) {
  if (event.type === 'conversation.child_activated') {
    return childActivatedEventSchema.safeParse(event).success;
  }
  if (event.type === 'conversation.child_retry_requested') {
    return childRetryRequestedEventSchema.safeParse(event).success;
  }
  if (event.type === 'conversation.child_start_failed') {
    return childStartFailedEventSchema.safeParse(event).success;
  }
  return event.type !== 'conversation.child_requested' ||
    childRequestedEventSchema.safeParse(event).success;
}
