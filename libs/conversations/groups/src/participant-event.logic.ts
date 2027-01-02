/** @file Build the event for a participant change and recognise the same change on a retry. */

import { ChatStream } from '@opencrane/events-conversations/identity';
import {
  explicitChildJoin, sharedChildContext,
} from '@opencrane/events-conversations-membership/children';
import type { EventEnvelope } from '@opencrane/events-envelope/types';
import type { StoredEvent } from '@opencrane/event-store/contract';
import { envelope } from '@opencrane/event-store/model-event';
import type { ParticipationOptions as ChatOptions } from '@opencrane/people-groups/options';
import { ChatConflict } from '@opencrane/conversations-writes';
import { EventSource, PrincipalKind } from '@opencrane/events-envelope';
import { participantAction } from '@opencrane/protocol-chat-participants';
import { ConversationEventType } from '@opencrane/events-conversations/names';

import type { Input } from './models/participant-command.model.ts';

/** Refuse a retry that uses an earlier command ID for a different action. */
const commandIdReused = 'Participant command id reused';

/** Record who made the change and which side conversation they reviewed. */
function participantData(input: Input, memberId: string, conversationId: string,
  sharedChild: boolean)
{
  const childFields = sharedChild
    ? { contextKind: sharedChildContext, reviewPosition: input.expectedAccessPosition }
    : undefined;
  if (input.action === participantAction.Add) {
    const data = { conversationId, participantId: input.participantId, addedBy: memberId };
    if (childFields)
      return { ...data, ...childFields, joinKind: explicitChildJoin };
    return data;
  }
  let participantId = memberId;
  if (input.action === participantAction.Remove)
    participantId = input.participantId;
  return { conversationId, participantId, removedBy: memberId, ...childFields };
}

/** Reject an ID reused for a different chat, person or change. */
export function verifyRetry(row: StoredEvent, event: EventEnvelope)
{
  const previous = row.event;
  const fields = previous.data;
  const wanted = event.data;
  if (previous.id !== event.id || previous.silo !== event.silo ||
      previous.subject !== event.subject || previous.type !== event.type ||
      previous.principal?.kind !== PrincipalKind.Human || previous.principal.id !== event.principal?.id) {
    throw new ChatConflict(commandIdReused);
  }
  for (const key of Object.keys(wanted)) {
    if (fields[key] !== wanted[key])
      throw new ChatConflict(commandIdReused);
  }
}

/** Bind the participant change to the member who submitted it. */
export function participantEvent(options: ChatOptions, memberId: string, conversationId: string,
  input: Input, sharedChild: boolean)
{
  const subject = `${ChatStream.Participation}-${conversationId}`;
  const data = participantData(input, memberId, conversationId, sharedChild);
  const type = input.action === participantAction.Add
    ? ConversationEventType.ParticipantAdded : ConversationEventType.ParticipantRemoved;
  const event = envelope(options.silo, subject, type, data, input.id);
  event.commandId = input.id;
  event.source = EventSource.Server;
  event.principal = { kind: PrincipalKind.Human, id: memberId };
  return event;
}
