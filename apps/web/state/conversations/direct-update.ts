import type { ChatRow, ServerMessage } from '@opencrane/protocol';
import {
  DirectUpdateKind, ParticipantEvent, type DirectUpdate, type ParticipantChange,
} from './direct-update.types';

/** Ask for updates since the last visible position in this generation of the conversation. */
export function directSubscription(conversationId: string, position: number,
  generation: number) {
  return {
    type: 'subscribe' as const, topic: 'conversation' as const, conversationId,
    since: position, generation,
  };
}

/** Decide whether to accept the next checked message or request missing history. */
export function readDirectUpdate(
  message: ServerMessage, conversationId: string, generation: number, position: number,
): DirectUpdate
{
  if (!('topic' in message) || message.topic !== 'conversation')
    return { kind: DirectUpdateKind.Ignore };
  if (message.type === 'private_reply' || message.type === 'private_output_cleared')
    return { kind: DirectUpdateKind.Ignore };
  if (message.conversationId !== conversationId)
    return { kind: DirectUpdateKind.Ignore };
  if (message.type === 'refused')
    return { kind: DirectUpdateKind.AccessChanged };
  if (message.type === 'resync' || message.generation !== generation)
    return { kind: DirectUpdateKind.Reload };
  if (message.type !== 'event' || !message.row || message.row.position <= position)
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
