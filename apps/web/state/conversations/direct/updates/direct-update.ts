/** @file Check access and message order before updating a direct or group chat. */

import { chatSubscribeSchema, chatUpdateKind } from '@opencrane/protocol-chat-feed';
import type { ChatRow } from '@opencrane/protocol-chat-feed/types';
import type { ServerMessage } from '@opencrane/protocol-connection-socket/types';
import { isPrivateFrame } from '../../../connection/private-frame';
import {
  DirectUpdateKind, ParticipantEvent, type DirectUpdate, type ParticipantChange,
} from './direct-update.types';

/** Ask for updates since the last visible position in this generation of the conversation. */
export function conversationSubscription(conversationId: string, position: number, generation: number)
{
  return {
    type: chatSubscribeSchema.shape.type.value,
    topic: chatSubscribeSchema.shape.topic.value,
    conversationId,
    since: position,
    generation,
  };
}

/** Decide whether to accept the next checked message or request missing history. */
export function readDirectUpdate(
  message: ServerMessage, conversationId: string, generation: number, position: number,
): DirectUpdate
{
  if (!('topic' in message) || message.topic !== chatSubscribeSchema.shape.topic.value)
    return { kind: DirectUpdateKind.Ignore };
  if (isPrivateFrame(message))
    return { kind: DirectUpdateKind.Ignore };
  if (message.conversationId !== conversationId)
    return { kind: DirectUpdateKind.Ignore };
  if (message.type === chatUpdateKind.refused)
    return { kind: DirectUpdateKind.AccessChanged };
  if (message.type === chatUpdateKind.resync || message.generation !== generation)
    return { kind: DirectUpdateKind.Reload };
  if (message.type !== chatUpdateKind.event || !message.row || message.row.position <= position)
    return { kind: DirectUpdateKind.Ignore };
  if (message.row.position !== position + 1)
    return { kind: DirectUpdateKind.Reload };
  const participant = readParticipantChange(message.row);
  if (participant)
    return { kind: DirectUpdateKind.Append, row: message.row, participant };
  return { kind: DirectUpdateKind.Append, row: message.row };
}

/** Ignore a missing or malformed participant ID without discarding an otherwise valid row. */
function readParticipantChange(row: ChatRow): ParticipantChange | undefined
{
  if (row.type !== ParticipantEvent.Added && row.type !== ParticipantEvent.Removed)
    return undefined;
  if (typeof row.data['participantId'] !== 'string')
    return undefined;
  return { type: row.type, participantId: row.data['participantId'] };
}
