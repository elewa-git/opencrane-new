/**
 * @file Save each conversation event to the tables behind chat history.
 *
 * Workers run this projection. It checks an event, updates the chat and its people, saves the
 * feed entry and then tells waiting readers that the chat has changed.
 */
import { participantEventPrefix } from '@opencrane/events-conversations/names';
import { ChatStream } from '@opencrane/events-conversations/identity';
import { ComputerReportType } from '@opencrane/events-conversations-reports';
import type { EventEnvelope } from '@opencrane/events-envelope/types';
import type { Projection } from '@opencrane/projections/models/projection';
import type { StoredEvent } from '@opencrane/event-store/contract';
import type { Query } from '@opencrane/projections/db';
import { applyConversationPreference } from '@opencrane/projections-conversations-preferences';
import { indexDecisionConversationEvent } from '@opencrane/projections-conversations-decisions';

import {
  requireLegacyReplay, requireActivityReplay, requireDecisionIndexReplay, createConversationTables,
  refuseMissingParticipation,
} from './conversation-tables.infra.ts';
import { conversationFeedEntry } from './conversation-feed-entry.logic.ts';
import { validateMode, foldConversation } from './conversation-participation.infra.ts';

/** Keep the chat tables that the server and workers read. */
export const conversations: Projection = {
  name: 'conversations',
  applyReplies,
  /** Refuse tables that need a rebuild, then create any that are missing. */
  async create(db)
  {
    await requireLegacyReplay(db);
    await requireActivityReplay(db);
    await requireDecisionIndexReplay(db);
    await createConversationTables(db);
    await refuseMissingParticipation(db);
  },
  /** Remove every chat table so that a rebuild can start again. */
  async drop(db)
  {
    const tables = 'conversation_participants, conversations, conversation_feed, ' +
      'conversation_legacy_participation, conversation_list_state, ' +
      'decision_conversation_events, decision_conversation_coverage';
    await db.query(`DROP TABLE IF EXISTS ${tables}`);
  },
  /** Save the event and index it for permission decisions in the same transaction. */
  async apply(db, event, position)
  {
    // Keep validation errors ahead of reference conflicts. The runner commits both together.
    await applyConversationEvent(db, event, position);
    await indexDecisionConversationEvent(db, event, position);
  },
};

/** Save a preference, or update the chat and its feed. Skip events that chats do not show. */
async function applyConversationEvent(db: Query, event: EventEnvelope, position: number)
{
  if (await applyConversationPreference(db, event, position)) {
    return;
  }
  const entry = conversationFeedEntry(event);
  if (!entry) {
    return;
  }
  const { conversationId, data } = entry;
  await validateMode(db, event, conversationId);
  await foldConversation(db, event, conversationId, position);
  if (event.subject === `${ChatStream.Conversation}-${conversationId}` &&
      event.type.startsWith(participantEventPrefix)) {
    await db.query('INSERT INTO conversation_legacy_participation VALUES ($1,$2,$3,$4)',
      [event.silo, conversationId, position, event.id]);
  }
  await db.query('INSERT INTO conversation_feed VALUES ($1,$2,$3,$4,$5,$6,$7)',
    [event.silo, conversationId, position, event.id, event.type, JSON.stringify(data), event.time]);
  await db.query("SELECT pg_notify('conversations', $1)", [event.silo]);
}

/**
 * Save adjacent pieces of a streamed reply with one insert, while keeping each piece’s own
 * position.
 */
async function applyReplies(db: Query, events: StoredEvent[]): Promise<void>
{
  const latest = new Map<string, { stored: StoredEvent; conversationId: string }>();
  const silos = new Set<string>();
  const values: Array<string | number> = [];
  const placeholders: string[] = [];
  for (const stored of events) {
    const event = stored.event;
    await indexDecisionConversationEvent(db, event, stored.sequence);
    if (event.type !== ComputerReportType.MessageDelta) {
      throw new Error('Expected a reply delta');
    }
    const entry = conversationFeedEntry(event);
    if (!entry) {
      throw new Error('Invalid reply delta');
    }
    const { conversationId, data } = entry;
    const identityFields = [event.silo, conversationId];
    const identity = JSON.stringify(identityFields);
    const current = { stored, conversationId };
    latest.set(identity, current);
    silos.add(event.silo);
    const offset = values.length;
    values.push(event.silo, conversationId, stored.sequence, event.id, event.type,
      JSON.stringify(data), event.time);
    placeholders.push(`($${offset + 1},$${offset + 2},$${offset + 3},$${offset + 4},` +
      `$${offset + 5},$${offset + 6},$${offset + 7})`);
  }
  // Adjacent deltas cannot change membership, activity or closure. Advance each
  // chat once, but retain every checked row, including hidden reports after close.
  for (const { stored, conversationId } of latest.values()) {
    await validateMode(db, stored.event, conversationId);
    await foldConversation(db, stored.event, conversationId, stored.sequence);
  }
  await db.query(`INSERT INTO conversation_feed VALUES ${placeholders.join(',')}`, values);
  for (const silo of silos) {
    await db.query("SELECT pg_notify('conversations', $1)", [silo]);
  }
}
