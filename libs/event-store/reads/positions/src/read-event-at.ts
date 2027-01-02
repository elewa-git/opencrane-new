/** @file Fetch one saved event when its position is already known. */
import type { StoredEvent } from '@opencrane/event-store/contract';
import type { EventStore } from '@opencrane/event-store/jetstream';

/** Return the event at exactly this position in the stream, or nothing when it is not there. */
export async function readEventAt(
  store: Pick<EventStore, 'readStream'>,
  subject: string,
  sequence: number,
  deadline: number,
): Promise<StoredEvent | undefined> {
  for await (const row of store.readStream(subject, sequence, deadline)) {
    if (row.sequence === sequence) {
      return row;
    }
    return undefined;
  }
  return undefined;
}
