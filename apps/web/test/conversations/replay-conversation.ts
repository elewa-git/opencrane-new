/** @file Show Server tests the same conversation and latest reply a member would see in Web. */

import type { ChatRow } from '@opencrane/protocol-chat-feed/types';
import { transcript } from '../../state/conversations/turns/chat-state.ts';

/**
 * Replay validated rows with the member’s pending stop, if any.
 * Fail if the replies under test never produced a visible turn.
 */
export function replayConversation(rows: ChatRow[], memberId: string, stoppingTurnId?: string)
{
  const turns = transcript(rows, memberId, stoppingTurnId);
  const latest = turns.at(-1);
  if (!latest)
    throw new Error('Expected a visible conversation turn');
  return { turns, latest };
}
