/** @file Build the event for a participant change and recognise the same change on a retry. */
import { z } from 'zod';

import type { EventEnvelope } from '@opencrane/events-envelope/types';
import type { StoredEvent } from '@opencrane/event-store/contract';
import { envelope } from '@opencrane/event-store/model-event';
import type { ParticipationOptions as ChatOptions } from '@opencrane/people-groups/options';
import { ChatConflict } from '@opencrane/conversations-writes';
import { PrincipalKind } from '@opencrane/events-envelope';
import { participantAction } from '@opencrane/protocol-chat-participants';
import { ConversationEventType } from '@opencrane/events-conversations/names';

import type { Input } from './models/participant-command.model.ts';

/** Record who made the change and which side conversation they reviewed. */
function participantData(input: Input, memberId: string, conversationId: string,
  sharedChild: boolean) {
  let childFields;
  if (sharedChild) {
    childFields = { contextKind: 'shared_child', reviewPosition: input.expectedAccessPosition };
  }
  if (input.action === 'add') {
    const data = { conversationId, participantId: input.participantId, addedBy: memberId };
    if (childFields) return { ...data, ...childFields, joinKind: 'explicit_child' };
    return data;
  }
  let participantId = memberId;
  if (input.action === 'remove') participantId = input.participantId;
  return { conversationId, participantId, removedBy: memberId, ...childFields };
}

/** Read the fields of a saved change without assuming which change it was. */
const eventFields = z.record(z.string(), z.unknown());

/** Reject an ID reused for a different chat, person or change. */
export function verifyRetry(row: StoredEvent, event: EventEnvelope)
{
  const previous = row.event;
  const fields = eventFields.parse(previous.data);
  const wanted = eventFields.parse(event.data);
  if (previous.id !== event.id || previous.silo !== event.silo ||
      previous.subject !== event.subject || previous.type !== event.type ||
      previous.principal?.kind !== PrincipalKind.Human || previous.principal.id !== event.principal?.id) {
    throw new ChatConflict('Participant command id reused');
  }
  for (const key of Object.keys(wanted)) {
    if (fields[key] !== wanted[key])
      throw new ChatConflict('Participant command id reused');
  }
}

/** Bind the participant change to the member who submitted it. */
export function participantEvent(options: ChatOptions, memberId: string, conversationId: string,
  input: Input, sharedChild: boolean)
{
  const subject = `participation-${conversationId}`;
  const data = participantData(input, memberId, conversationId, sharedChild);
  const type = input.action === participantAction.Add
    ? ConversationEventType.ParticipantAdded : ConversationEventType.ParticipantRemoved;
  const event = envelope(options.silo, subject, type, data, input.id);
  event.commandId = input.id;
  event.source = 'opencrane-server';
  event.principal = { kind: PrincipalKind.Human, id: memberId };
  return event;
}
