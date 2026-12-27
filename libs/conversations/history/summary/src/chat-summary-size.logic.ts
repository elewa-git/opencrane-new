/** @file Estimate how much memory a conversation summary uses so old ones can be dropped. */
import type { StoredEvent } from '@opencrane/event-store/contract';
import { ConversationEventType } from '@opencrane/events-conversations/names';

import type { ChatSummary } from './chat-summary.types.ts';

/** Estimate the storage cost of a saved command or report position. */
export function eventPositionSize(row: StoredEvent)
{
  const type = row.event.type;
  const compactBytes = 64 + row.event.id.length * 2;
  if (type === ConversationEventType.Created || type === ConversationEventType.MessagePosted ||
      type === ConversationEventType.TurnStopRequested) {
    return Math.max(256, compactBytes);
  }
  // Count the id and numeric position without retaining the report or its text.
  return compactBytes;
}

/** Estimate the space used by a conversation for the shared summary limit. */
export function chatSize(summary: ChatSummary)
{
  // Count compact replay positions separately so many reply chunks can stay warm.
  return summary.messages.size * 256 + summary.closedTurnIds.size * 128 +
    summary.cleanupEndedTurnIds.size * 128 + summary.reports.size * 256 +
    summary.reportCount * 64 + summary.eventPositionBytes +
    summary.stopRows.length * 512 + memorySize(summary);
}

/** Account for the Memory evidence retained across turns. */
function memorySize(summary: ChatSummary) {
  let bytes = (summary.memoryFailure?.length ?? 0) * 2;
  for (const context of summary.memoryContexts.values()) {
    bytes += 2048 + context.references.length * 1024;
    for (const saved of context.events.values()) {
      bytes += saved.length * 2 + 256;
    }
  }
  return bytes;
}
