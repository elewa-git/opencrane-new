/**
 * @file Work out who is in a conversation, what history they may see and whether it has closed.
 *
 * Access checks across the server rely on these answers. They come from saved events, so a removal
 * counts at once even while the permission service is catching up.
 */
import { readFirstEvent, FirstEventRefused } from '@opencrane/event-store-reads-positions/first';
import { conversationParticipation } from '@opencrane/people-access/initial-joins';
import { conversationEventId } from '@opencrane/events-conversations/identity';
import { conversationCreatedDataSchema } from '@opencrane/events-conversations-membership';
import { readStreamSummary, type SummaryKind } from '@opencrane/event-store-reads-summary';
import type { EventStore } from '@opencrane/event-store/jetstream';
import type { StoredEvent } from '@opencrane/event-store/contract';
import type { Query } from '@opencrane/projections/db';
import { ParticipationRefused } from './participation-refusals.logic.ts';
import { readerIdentity } from './reader-identity.schema.ts';
import type { Change, Changes } from './models/participation-change.model.ts';
import { addChange, participationChanges } from './participation-changes.infra.ts';

/** Confirm the conversation identity before using its initial list of participants. */
async function participationCreation(store: Pick<EventStore, 'readStream' | 'clock'>,
  silo: string, conversationId: string, deadline: number): Promise<StoredEvent> {
  const request = { silo, subject: `conversation-${conversationId}`,
    type: 'conversation.created', deadline };
  try {
    const creation = await readFirstEvent(store, request);
    if (conversationEventId(creation.event) !== conversationId) {
      throw new ParticipationRefused('Conversation refused');
    }
    return creation;
  } catch (error) {
    if (error instanceof FirstEventRefused) {
      const errorOptions = { cause: error };
      throw new ParticipationRefused('Conversation refused', errorOptions);
    }
    throw error;
  }
}

/** Check the conversation and silo when reconstructing changes from older events. */
function legacyChanges(legacy: StoredEvent[] | Changes, silo: string, conversationId: string) {
  if (legacy instanceof Map) {
    return legacy;
  }
  const changes: Changes = new Map<string, Change>();
  for (const row of legacy) {
    if (!row.event.type.startsWith('participant.')) {
      continue;
    }
    if (row.event.silo !== silo || conversationEventId(row.event) !== conversationId) {
      throw new ParticipationRefused('Conversation refused');
    }
    addChange(changes, row);
  }
  return changes;
}

/** Find the current participants and the first history the reader may see. */
export async function participation(store: Pick<EventStore, 'readStream' | 'clock'>,
  silo: string, conversationId: string, memberId: string,
  legacy: StoredEvent[] | Changes = [], deadline = performance.now() + 2000) {
  const creation = await participationCreation(store, silo, conversationId, deadline);
  const { created, joins } = conversationParticipation(creation);
  const changes = legacyChanges(legacy, silo, conversationId);
  const current = await participationChanges(store, silo, conversationId, deadline);
  const legacyPosition = applyChanges(joins, changes, conversationId);
  const currentPosition = applyChanges(joins, current, conversationId);
  const accessPosition = Math.max(creation.sequence, legacyPosition, currentPosition);
  const join = joins.get(memberId);
  if (!join) {
    throw new ParticipationRefused('Conversation refused');
  }
  const authorityRows = [creation];
  for (const currentJoin of joins.values()) {
    if (currentJoin.event.id !== creation.event.id) {
      authorityRows.push(currentJoin);
    }
  }
  return { created, creation, participantIds: [...joins.keys()], joinPosition: join.sequence,
    joinEventId: join.event.id, join, historyPosition: conversationHistoryPosition(creation, join),
    accessPosition, authorityRows };
}

/** Remove an earlier join before applying a later one for the same participant. */
function applyChanges(joins: Map<string, StoredEvent>, changes: Changes,
  conversationId: string) {
  let position = 0;
  for (const [participantId, change] of changes) {
    const row = change.row;
    if (conversationEventId(row.event) !== conversationId) {
      throw new ParticipationRefused('Conversation refused');
    }
    position = Math.max(position, change.position);
    if (change.hasRemoval) {
      joins.delete(participantId);
    }
    if (row.event.type === 'participant.added' && !joins.has(participantId)) {
      joins.set(participantId, row);
    }
  }
  return position;
}

type Closure = { closed: boolean };
/** Treat a conversation as open until a saved close is found. */
function emptyClosure(): Closure {
  return { closed: false };
}
/** Remember a close even when a participant leaves afterwards. */
function addClosure(closure: Closure, row: StoredEvent) {
  conversationEventId(row.event);
  if (row.event.type === 'conversation.closed') {
    closure.closed = true;
  }
}
/** Return the saved close status without sharing the mutable summary. */
function isClosed(closure: Closure) {
  return closure.closed;
}
const closureKind: SummaryKind<Closure> = {
  name: 'conversation-closure', keep: 256, empty: emptyClosure, add: addClosure,
};
/** Check for a close recorded separately from the messages. */
export function participationClosed(store: Pick<EventStore, 'readStream' | 'clock'>,
  silo: string, conversationId: string, deadline = performance.now() + 2000) {
  return readStreamSummary(store, silo, `participation-${conversationId}`,
    closureKind, deadline, isClosed);
}
const closureReaders = new WeakMap<object, Pick<EventStore, 'readStream' | 'clock'>>();

/** Reuse the same reader for old and current close records in each store. */
function closureReader(store: Pick<EventStore, 'readStream' | 'readEvent' | 'clock'>, db: Query) {
  let reader = closureReaders.get(store);
  if (reader) {
    return reader;
  }
  /** Read closes for the exact silo and conversation encoded in the request. */
  async function* readStream(subject: string, fromSequence = 1, deadline = Infinity) {
    const value: unknown = JSON.parse(subject);
    const identity = readerIdentity.parse(value);
    const [silo, conversationId] = identity;
    yield* closureRecords(store, db, silo, conversationId, fromSequence, deadline);
  }
  reader = { readStream, clock: store.clock };
  closureReaders.set(store, reader);
  return reader;
}

/** Check both places a close could have been saved. */
export function conversationClosed(store: Pick<EventStore, 'readStream' | 'readEvent' | 'clock'>,
  db: Query, silo: string, conversationId: string, deadline: number) {
  const reader = closureReader(store, db);
  const subject = JSON.stringify([silo, conversationId]);
  return readStreamSummary(reader, silo, subject, closureKind, deadline, isClosed);
}

/** Verify an indexed close or read new participation changes without reading messages. */
async function* closureRecords(store: Pick<EventStore, 'readStream' | 'readEvent' | 'clock'>,
  db: Query, silo: string, conversationId: string, checkedFrom: number, deadline: number) {
  // Confirm older closes by their saved position. Upgrade with old writers stopped
  // and the conversation worker caught up before starting this server.
  const result = await db.query<{ position: string; event_id: string }>(
    `SELECT position, event_id FROM conversation_feed
      WHERE silo = $1 AND conversation_id = $2 AND type = 'conversation.closed'
      ORDER BY position DESC LIMIT 1`, [silo, conversationId]);
  const reference = result.rows[0];
  if (reference) {
    const row = await store.readEvent(Number(reference.position), deadline);
    if (row.event.silo !== silo || conversationEventId(row.event) !== conversationId ||
        row.event.id !== reference.event_id || row.event.type !== 'conversation.closed') {
      throw new Error('Conversation history changed');
    }
    yield row;
    return;
  }
  // Read only access changes. Messages and reports cannot use a viewer's check time.
  for await (const row of store.readStream(`participation-${conversationId}`, checkedFrom,
    deadline)) {
    if (row.event.silo !== silo || conversationEventId(row.event) !== conversationId) {
      throw new ParticipationRefused('Conversation refused');
    }
    yield row;
    if (row.event.type === 'conversation.closed') {
      return;
    }
  }
}

/** Refuse to start until the conversation worker has indexed older closes. */
export async function requireLegacyClosesProjected(store: EventStore, db: Query) {
  // Check once at startup. Older closes must be indexed before new writers start.
  const position = await store.head('conversation-*');
  const result = await db.query<{ sequence: string }>(
    "SELECT sequence FROM projection_checkpoints WHERE name = 'conversations'");
  const projected = Number(result.rows[0]?.sequence ?? 0);
  if (projected < position) {
    throw new Error('Conversation worker must catch up before server startup');
  }
}

/** Find the first visible event without changing which join grants access. */
export function conversationHistoryPosition(creation: StoredEvent, join: StoredEvent) {
  const created = conversationCreatedDataSchema.parse(creation.event.data);
  // Release shared child history from creation while keeping the authority join separate.
  if ('contextKind' in created) return creation.sequence;
  return join.sequence;
}
