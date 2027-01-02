/** @file Keep the internal conversations that prepare routines out of ordinary chat history. */
import { ChatRefused } from '@opencrane/conversations-participation/chat-refusals';
import type { ParticipationOptions as ChatOptions } from '@opencrane/people-groups/options';
import { isPublicChatId } from '@opencrane/conversations-sessions-access/public-id';
import { chatDisplayData } from './display.ts';

/** Check the original creation record even when the requested page starts later. */
export async function requirePublicHistory(options: ChatOptions, conversationId: string) {
  if (!isPublicChatId(conversationId)) throw new ChatRefused('Conversation unavailable');
  // Check creation separately because a history cursor can skip the preparation marker.
  // Read computer status here too, so a page needs no extra database round trip.
  const created = await options.db.query<{
    data: unknown; chat_state: 'ready' | 'starting' | 'recovering';
    recovered: boolean; lost_at: string | null;
  }>(
    `SELECT f.data, c.chat_state, c.recovered, c.lost_at FROM conversation_feed f
      LEFT JOIN computers c ON c.silo = f.silo AND c.assistant_id = f.data->>'assistantId'
      WHERE f.silo = $1 AND f.conversation_id = $2 AND f.type = 'conversation.created'`,
    [options.silo, conversationId]);
  for (const row of created.rows) {
    chatDisplayData('conversation.created', row.data);
  }
  return created.rows[0];
}
