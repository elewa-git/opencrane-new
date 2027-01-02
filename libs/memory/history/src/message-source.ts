/** @file Verify a Memory citation against the saved message and the reader's current access. */
import { chatAccess } from '@opencrane/conversations-participation/access';
import { readEventAt } from '@opencrane/event-store-reads-positions/at';
import { ConversationEventType } from '@opencrane/events-conversations/names';
import { ComputerReportType } from '@opencrane/events-conversations-reports';
import { MemoryRefused } from '@opencrane/memory';
import type { MemoryOptions } from '@opencrane/memory/access/types';

import type { MessageSource } from './facts.types.ts';

const sourceLookupMs = 1_000;

/** Refuse a malformed assistant report before comparing the cited message identifier. */
function matchesMessage<Fields>(fields: Fields, messageId: string)
{
  if (typeof fields !== 'object' || fields === null || !('messageId' in fields))
    return false;
  return fields.messageId === messageId;
}

/** Check the current conversation membership and the saved message behind a source. */
export async function messageAccess(options: MemoryOptions, requester: string,
  source: MessageSource)
{
  if (!options.chat) {
    throw new Error('Source access unavailable');
  }
  const request = { memberId: requester, conversationId: source.conversationId };
  const access = await chatAccess(options.chat, request);
  const deadline = performance.now() + sourceLookupMs;
  const subject = `conversation-${source.conversationId}`;
  const position = await options.store.head(subject, deadline);
  const checkpoint = await options.chat.db.query<{ sequence: string }>(
    "SELECT sequence FROM projection_checkpoints WHERE name='conversations'");
  if (Number(checkpoint.rows[0]?.sequence ?? -1) < position) {
    throw new Error('Source messages are still being updated');
  }
  const result = await options.chat.db.query<{ position: string }>(`
    SELECT position FROM conversation_feed WHERE silo=$1 AND conversation_id=$2
      AND position >= $4
      AND ((type='message.posted' AND event_id=$3)
        OR (type='agent.message_completed' AND data->>'messageId'=$3)) LIMIT 1`,
    [options.silo, source.conversationId, source.messageId, access.joinPosition]);
  const candidate = result.rows[0];
  if (!candidate) {
    throw new MemoryRefused();
  }
  // Check the saved event too. A read-table rebuild must never invent a source message.
  const row = await readEventAt(options.store, subject, Number(candidate.position), deadline);
  if (!row || row.event.silo !== options.silo) {
    throw new Error('Source message unavailable');
  }
  const event = row.event;
  if (event.type === ConversationEventType.MessagePosted && event.id === source.messageId) {
    return;
  }
  if (event.type === ComputerReportType.MessageCompleted &&
      matchesMessage(event.data, source.messageId)) {
    return;
  }
  throw new MemoryRefused();
}
