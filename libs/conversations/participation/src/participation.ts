import { readFirstEvent, FirstEventRefused } from '@opencrane/event-store-reads-positions/first';
import { conversationParticipation } from '@opencrane/people-access/initial-joins';
import { conversationEventId } from '@opencrane/events-conversations/identity';
import { conversationCreatedDataSchema } from '@opencrane/events-conversations-membership';
import {
  readStreamSummary,
  WrongSiloError,
  type SummaryKind,
} from '@opencrane/event-store-reads-summary';
import type { EventStore } from '@opencrane/event-store/jetstream';
import type { StoredEvent } from '@opencrane/event-store/contract';
import type { Query } from '@opencrane/projections/db';
import { z } from 'zod';

export class ParticipationRefused extends Error {}
export class ParticipationApplying extends Error {}
const participantFields = { participantId: z.string() };
const participant = z.object(participantFields);
const readerIdentityFields = [z.string(), z.string()] as const;
const readerIdentity = z.tuple(readerIdentityFields);
// Keep the first join of each period and remember removals that replace an older period.
type Change = { row: StoredEvent; hasRemoval: boolean; position: number };
type Changes = Map<string, Change>;

/** Keep each conversation's changes in a separate map. */
function emptyChanges(): Changes {
  return new Map<string, Change>();
}
/** Keep the earliest join after the latest removal and track the last change. */
function addChange(changes: Changes, row: StoredEvent) {
  const event = row.event;
  if (event.type === 'conversation.closed') {
    conversationEventId(event);
    return;
  }
  if (!['participant.added', 'participant.removed'].includes(event.type)) {
    throw new Error('Invalid participation event');
  }
  conversationEventId(event);
  const memberId = participant.parse(event.data).participantId;
  const previous = changes.get(memberId);
  let changeRow = row;
  let hasRemoval = previous?.hasRemoval ?? false;
  if (event.type === 'participant.removed') {
    hasRemoval = true;
  } else if (previous?.row.event.type === 'participant.added') {
    changeRow = previous.row;
  }
  const change = { row: changeRow, hasRemoval, position: row.sequence };
  changes.set(memberId, change);
}
/** Count the participants whose changes use the summary allowance. */
function changeCount(changes: Changes) {
  return changes.size;
}
/** Let callers change their copy without affecting the saved summary. */
function copyChanges(changes: Changes) {
  return new Map(changes);
}
const changesKind: SummaryKind<Changes> = {
  name: 'conversation-participation', keep: 256, empty: emptyChanges, add: addChange,
  budget: { limit: 8192, size: changeCount },
};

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

/** Read only the participation stream for changes since the last check. */
export function participationChanges(store: Pick<EventStore, 'readStream' | 'clock'>,
  silo: string, conversationId: string, deadline = performance.now() + 2000) {
  return readStreamSummary(store, silo, `participation-${conversationId}`,
    changesKind, deadline, copyChanges);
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

type Membership = { active: boolean };
/** Require a saved join before treating a member as active. */
function emptyMembership(): Membership {
  return { active: false };
}
/** Verify the member identity before applying a join or removal. */
function addMembership(membership: Membership, row: StoredEvent) {
  const memberFields = { memberId: z.string() };
  const memberSchema = z.object(memberFields);
  const member = memberSchema.parse(row.event.data);
  const memberId = member.memberId;
  if (row.event.subject !== `member-${memberId}`) {
    throw new Error('Membership history changed');
  }
  if (row.event.type === 'member.joined' || row.event.type === 'silo.owner_bootstrapped') {
    membership.active = true;
  }
  if (row.event.type === 'member.removed') {
    membership.active = false;
  }
}
/** Share the current membership status without exposing the mutable summary. */
function membershipActive(membership: Membership) {
  return membership.active;
}
const membershipKind: SummaryKind<Membership> = {
  name: 'chat-membership', keep: 256, empty: emptyMembership, add: addMembership,
};
/** Check membership without disclosing whether another silo knows the member. */
export async function chatMembership(store: Pick<EventStore, 'readStream' | 'clock'>, silo: string,
  memberId: string, deadline = performance.now() + 2000) {
  try {
    return await readStreamSummary(store, silo, `member-${memberId}`, membershipKind,
      deadline, membershipActive);
  } catch (error) {
    // Refuse foreign ids without revealing whether another silo has recorded them.
    if (error instanceof WrongSiloError) {
      const errorOptions = { cause: error };
      throw new ParticipationRefused('Active silo membership required', errorOptions);
    }
    throw error;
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
