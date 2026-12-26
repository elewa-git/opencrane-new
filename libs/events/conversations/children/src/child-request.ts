/** @file Validate child conversation requests, failures and retries against the saved intent. */
import { z } from 'zod';

import { budgetRootAllowanceSetDataSchema } from '@opencrane/events-budgets/roots';
import { sharedChildConversationSchema } from '@opencrane/events-conversations-membership/children';
import { chatIdSchema } from '@opencrane/events-conversations/ids';
import { event } from '@opencrane/events-definitions';
import { EventSource, PrincipalKind, eventEnvelopeSchema } from '@opencrane/events-envelope';
import type { EventEnvelope } from '@opencrane/events-envelope/types';

import {
  childActivated,
  childActivatedEvent,
  childActivatedEventSchema,
  isChildStartCommand,
  maximumStartAttempts,
  startAttemptSchema,
} from './child-activation.ts';

/** Identify a reviewed request saved before the first child message. */
export const childRequested = 'conversation.child_requested';

/** Identify a refusal that stopped work before the child could start. */
export const childStartFailed = 'conversation.child_start_failed';

/** Identify a member's request to resume work after a saved refusal. */
export const childRetryRequested = 'conversation.child_retry_requested';

/** Record how far the failed attempt got before work stopped. */
export const ChildStartStage = {
  /** The child conversation could not be created. */
  Create: 'create',
  /** The first message could not be saved. */
  FirstInput: 'first_input',
  /** The saved input could not be confirmed for the first turn. */
  Activation: 'activation',
} as const;

/** Keep the reason for a refused attempt independent of any private error text. */
export const ChildStartReason = {
  /** A required participant or assistant no longer has access. */
  AccessRefused: 'access_refused',
  /** The conversation stopped accepting work. */
  ConversationClosed: 'conversation_closed',
  /** A saved reference no longer matches the request. */
  RecordChanged: 'record_changed',
} as const;

const integer = z.int();
const firstRetry = 2;
const retryAttempt = integer.min(firstRetry);
const fields = sharedChildConversationSchema.shape;
const request = z.strictObject({
  conversationId: fields.conversationId,
  sourceMessageId: chatIdSchema,
  sourcePosition: integer.positive(),
  requestId: chatIdSchema,
  childConversationId: fields.conversationId,
  firstInputId: chatIdSchema,
  createdBy: chatIdSchema,
  assistantId: chatIdSchema,
  payingGroupId: chatIdSchema,
  allowanceBoundCents: budgetRootAllowanceSetDataSchema.shape.allowanceCents,
  initialJoins: fields.initialJoins,
});

/** Check distinct chats and earlier joins for every participant, including the requester. */
function validReferences(data: z.infer<typeof request>)
{
  const people = new Set<string>();
  for (const join of data.initialJoins)
  {
    if (people.has(join.participantId) || join.parentJoinPosition >= data.sourcePosition)
      return false;

    people.add(join.participantId);
  }

  return people.has(data.createdBy) && data.childConversationId !== data.conversationId;
}

/** Check the shared conversation choices before accepting a request. */
export const childRequestedDataSchema = request.refine(validReferences);

const envelope = eventEnvelopeSchema(childRequestedDataSchema);

/** Accept a request only from the Server on behalf of the member who created it. */
function validWriter(saved: z.infer<typeof envelope>)
{
  return isChildStartCommand(saved, childRequested) &&
    saved.principal?.kind === PrincipalKind.Human &&
    saved.principal.id === saved.data.createdBy;
}

/** Match the request to the member and parent conversation that issued it. */
export const childRequestedEventSchema = envelope.refine(validWriter);

const example: z.infer<typeof childRequestedDataSchema> = {
  conversationId: 'parent',
  sourceMessageId: 'source',
  sourcePosition: 2,
  requestId: 'request',
  childConversationId: 'child',
  firstInputId: 'input',
  createdBy: 'alice',
  assistantId: 'assistant',
  payingGroupId: 'team',
  allowanceBoundCents: 1000,
  initialJoins: [{ participantId: 'alice', parentJoinEventId: 'join', parentJoinPosition: 1 }],
};

const childRequestEvent = event(
  childRequested,
  'conversation',
  'The server saved a reviewed child request without copying source text.',
  childRequestedDataSchema,
  example,
);

/** Identify the stage and reason that prevented this attempt from starting. */
export const childStartFailedDataSchema = z.strictObject({
  conversationId: chatIdSchema,
  requestId: chatIdSchema,
  childConversationId: chatIdSchema,
  intentEventId: chatIdSchema,
  attempt: startAttemptSchema,
  stage: z.enum(ChildStartStage),
  reason: z.enum(ChildStartReason),
});

const failedEnvelope = eventEnvelopeSchema(childStartFailedDataSchema);

/** Allow only Server to record a failed attempt on the parent stream. */
function validFailureWriter(saved: z.infer<typeof failedEnvelope>)
{
  return isChildStartCommand(saved, childStartFailed) &&
    saved.principal?.kind === PrincipalKind.System &&
    saved.principal.id === EventSource.Server;
}

/** Check both the failure fields and the authority of the service that saved them. */
export const childStartFailedEventSchema = failedEnvelope.refine(validFailureWriter);

const failureExample = {
  conversationId: 'parent',
  requestId: 'request',
  childConversationId: 'child',
  intentEventId: 'intent',
  attempt: 1,
  stage: ChildStartStage.Create,
  reason: ChildStartReason.AccessRefused,
} as const;

const childStartFailedEvent = event(
  childStartFailed,
  'conversation',
  'The server saved a proven refusal before a child could start.',
  childStartFailedDataSchema,
  failureExample,
);

/** Tie a second or third attempt to the previous saved failure. */
export const childRetryRequestedDataSchema = z.strictObject({
  conversationId: chatIdSchema,
  requestId: chatIdSchema,
  retryId: chatIdSchema,
  failureEventId: chatIdSchema,
  attempt: retryAttempt.max(maximumStartAttempts),
});

const retryEnvelope = eventEnvelopeSchema(childRetryRequestedDataSchema);

/** Require a human command through Server before accepting another attempt. */
function validRetryWriter(saved: z.infer<typeof retryEnvelope>)
{
  return isChildStartCommand(saved, childRetryRequested) &&
    saved.principal?.kind === PrincipalKind.Human;
}

/** Check the member command and its reference to the failed attempt. */
export const childRetryRequestedEventSchema = retryEnvelope.refine(validRetryWriter);

const retryExample = {
  conversationId: 'parent',
  requestId: 'request',
  retryId: 'retry',
  failureEventId: 'failure',
  attempt: firstRetry,
};

const childRetryRequestedEvent = event(
  childRetryRequested,
  'conversation',
  'The requester asked to resume a saved child failure with the original choices.',
  childRetryRequestedDataSchema,
  retryExample,
);

/** Register the initial request, failure, retry and activation in replay order. */
export const childRequestEvents = [
  childRequestEvent, childStartFailedEvent, childRetryRequestedEvent, childActivatedEvent,
];

/** Check the saved writer for child startup events. Leave other event types to their owners. */
export function validChildRequest(event: EventEnvelope)
{
  if (event.type === childActivated)
    return childActivatedEventSchema.safeParse(event).success;

  if (event.type === childRetryRequested)
    return childRetryRequestedEventSchema.safeParse(event).success;

  if (event.type === childStartFailed)
    return childStartFailedEventSchema.safeParse(event).success;

  return event.type !== childRequested ||
    childRequestedEventSchema.safeParse(event).success;
}
