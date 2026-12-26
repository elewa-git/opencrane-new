/** @file Read one silo’s recorded history, including conversation closures from participation. */
import { ConversationEventType } from '@opencrane/events-conversations/names';

import type { EventStore } from './jetstream.ts';
import type { StoredEvent } from './contract.ts';

/** Let callers hide a stream that contains a record from another silo. */
export const wrongSilo = 'Wrong silo';

/** Read one silo's stream. Include closure from participation under the same deadline. */
export async function history(store: Pick<EventStore, 'readStream'>,
  subject: string, silo: string, deadline = Infinity)
{
  const rows: StoredEvent[] = [];
  for await (const row of store.readStream(subject, 1, deadline)) {
    if (row.event.silo !== silo)
      throw new Error(wrongSilo);
    rows.push(row);
  }
  if (subject.startsWith('conversation-')) {
    const conversationId = subject.slice('conversation-'.length);
    for await (const row of store.readStream(`participation-${conversationId}`, 1, deadline)) {
      if (row.event.silo !== silo)
        throw new Error(wrongSilo);
      if (row.event.type === ConversationEventType.Closed)
        rows.push(row);
    }
    rows.sort(compareEventPosition);
  }
  return rows;
}
/** Restore log order after combining events from two streams. */
function compareEventPosition(first: StoredEvent, second: StoredEvent)
{
  return first.sequence - second.sequence;
}
