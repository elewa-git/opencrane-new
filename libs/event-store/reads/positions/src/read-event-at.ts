import type { StoredEvent } from '@opencrane/event-store/contract';
import type { EventStore } from '@opencrane/event-store/jetstream';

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
