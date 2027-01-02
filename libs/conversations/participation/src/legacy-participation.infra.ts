/**
 * @file Read joins and removals saved before participation had its own stream.
 *
 * Older conversations recorded them among the messages. An indexed table gives their positions,
 * and each one is checked against the original event before it counts.
 */
import { conversationEventId } from '@opencrane/events-conversations/identity';
import { readStreamSummary, type SummaryKind } from '@opencrane/event-store-reads-summary';
import type { EventStore } from '@opencrane/event-store/jetstream';
import type { Query } from '@opencrane/projections/db';

import { readerIdentity } from './reader-identity.schema.ts';
import type { Changes } from './models/participation-change.model.ts';
import { copyChanges, changesKind } from './participation-changes.infra.ts';

// Keep verified old changes separately. New changes belong to the small participation stream.
const legacyReaders = new WeakMap<object, Pick<EventStore, 'readStream' | 'clock'>>();

const legacyKind: SummaryKind<Changes> = {
  ...changesKind, name: 'conversation-legacy-participation',
};

/** Reuse a reader for each store so verified changes can be read incrementally. */
function legacyReader(store: Pick<EventStore, 'readEvent' | 'clock'>, db: Query) {
  let reader = legacyReaders.get(store);
  if (reader) {
    return reader;
  }
  /** Check each old participation record against the event at its saved position. */
  async function* readStream(subject: string, fromSequence = 1, deadline = Infinity) {
    const value: unknown = JSON.parse(subject);
    const [silo, conversationId] = readerIdentity.parse(value);
    const result = await db.query<{ position: string; event_id: string }>(
      `SELECT position, event_id FROM conversation_legacy_participation
        WHERE silo = $1 AND conversation_id = $2 AND position >= $3 ORDER BY position`,
      [silo, conversationId, fromSequence]);
    for (const reference of result.rows) {
      const row = await store.readEvent(Number(reference.position), deadline);
      if (row.event.id !== reference.event_id || row.event.silo !== silo ||
          row.event.subject !== `conversation-${conversationId}` ||
          conversationEventId(row.event) !== conversationId) {
        throw new Error('Conversation access history changed');
      }
      yield row;
    }
  }
  reader = { readStream, clock: store.clock };
  legacyReaders.set(store, reader);
  return reader;
}

// Stop old workers before replay. New commands cannot write to the old subject.
/** Find changes recorded before participation had its own stream. */
export function legacyParticipation(store: Pick<EventStore, 'readEvent' | 'clock'>,
  db: Query, silo: string, conversationId: string, deadline: number) {
  const reader = legacyReader(store, db);
  const subject = JSON.stringify([silo, conversationId]);
  return readStreamSummary(reader, silo, subject, legacyKind, deadline, copyChanges);
}
