import type { ServerMessage } from '@opencrane/protocol';
import type { DirectUpdate } from './direct-update.types';

/** Decide whether to accept the next checked message or request missing history. */
export function readDirectUpdate(
  message: ServerMessage, conversationId: string, generation: number, position: number,
): DirectUpdate
{
  if (!('topic' in message) || message.topic !== 'conversation')
    return { kind: 'ignore' };
  if (message.type === 'private_reply' || message.type === 'private_output_cleared')
    return { kind: 'ignore' };
  if (message.conversationId !== conversationId)
    return { kind: 'ignore' };
  if (message.type === 'refused')
    return { kind: 'access_changed' };
  if (message.type === 'resync' || message.generation !== generation)
    return { kind: 'reload' };
  if (message.type !== 'event' || !message.row || message.row.position <= position)
    return { kind: 'ignore' };
  if (message.row.position !== position + 1)
    return { kind: 'reload' };
  return { kind: 'append', row: message.row };
}
