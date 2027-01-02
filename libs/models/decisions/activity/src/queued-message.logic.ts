/**
 * @file
 * Find the message that asked for a turn.
 *
 * Models needs its position to apply the spending stops in force when the member sent it.
 */
import { ConversationEventType } from '@opencrane/events-conversations/names';
import type { StoredEvent } from '@opencrane/event-store/contract';

import { savedTurnId } from './activity-changes.logic.ts';

/** Find the original message in the history already loaded for this turn. */
export function queuedMessage(conversation: StoredEvent[], turn: StoredEvent)
{
  const turnId = savedTurnId(turn.event);

  /** Match this turn in the conversation already read before checking access. */
  function requestedTurn(row: StoredEvent)
  {
    return row.event.type === ConversationEventType.MessagePosted && row.event.id === turnId;
  }
  return conversation.find(requestedTurn);
}

/** Use the original message position for spending stops. Older turns may have no message. */
export function queuedPosition(conversation: StoredEvent[], turn: StoredEvent) {
  const queued = queuedMessage(conversation, turn);
  return queued?.sequence ?? turn.sequence;
}
