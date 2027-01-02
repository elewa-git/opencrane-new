/** @file Check that a member can already see the message they claim to have read. */
import { ChatStream } from '@opencrane/events-conversations/identity';
import { ChatConflict } from '@opencrane/conversations-writes';
import type { ParticipationOptions as ChatOptions } from '@opencrane/people-groups/options';
import { isHiddenConversationRow } from '@opencrane/projections-conversations-feed/reading';

import type { ReadCommand, VisiblePreferenceRow } from './state.types.ts';
import { conversationReference } from './preference.validators.ts';

const rowUnavailable = 'Read row is not available';

/** Require a visible row and its matching saved event before advancing a read position. */
export async function verifyRead(
  options: ChatOptions,
  conversationId: string,
  input: ReadCommand,
  historyPosition: number,
  deadline: number,
)
{
  if (input.throughPosition < historyPosition)
    throw new ChatConflict('Read precedes this join');
  // Accept only a row that the history reader can already return to this device.
  const visible = await options.db.query<VisiblePreferenceRow>(
    `SELECT f.event_id, f.type, f.data, c.closed_position FROM conversation_feed f
      JOIN conversations c ON c.silo=f.silo AND c.conversation_id=f.conversation_id
      WHERE f.silo=$1 AND f.conversation_id=$2 AND f.position=$3 AND f.event_id=$4`,
    [options.silo, conversationId, input.throughPosition, input.throughEventId]);
  const target = visible.rows[0];
  if (!target)
    throw new ChatConflict(rowUnavailable);
  const closedPosition = Number(target.closed_position ?? 0);
  if (isHiddenConversationRow(target.type, target.data, input.throughPosition, closedPosition)) {
    throw new ChatConflict(rowUnavailable);
  }
  const row = await options.store.readEvent(input.throughPosition, deadline);
  const data = conversationReference.safeParse(row.event.data);
  const subjects = [
    `${ChatStream.Conversation}-${conversationId}`,
    `${ChatStream.Participation}-${conversationId}`,
  ];
  if (row.sequence !== input.throughPosition || row.event.silo !== options.silo ||
      row.event.id !== input.throughEventId || !subjects.includes(row.event.subject) ||
      !data.success || data.data.conversationId !== conversationId) {
    throw new ChatConflict('Read reference changed');
  }
}
