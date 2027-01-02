/**
 * @file Find the few conversation events that a permission decision needs, without reading the
 * whole chat.
 *
 * The conversation projection fills this index. Before each decision, the reader checks that the
 * index has every event. A gap stops the decision instead of hiding a refusal.
 */
import { matchesConversationRead } from '@opencrane/event-store/contract';
import { z } from 'zod';
import type { EventEnvelope } from '@opencrane/events-envelope/types';
import type { Query } from '@opencrane/projections/db';

/** Create the index and the separate count that shows whether a chat is missing events. */
export async function createDecisionConversationIndex(db: Query) {
  await db.query(`CREATE TABLE IF NOT EXISTS decision_conversation_events (
    silo TEXT NOT NULL, conversation_id TEXT NOT NULL, position BIGINT NOT NULL,
    event_id TEXT NOT NULL, type TEXT NOT NULL, turn_id TEXT,
    PRIMARY KEY (silo, conversation_id, position))`);
  await db.query(`CREATE UNIQUE INDEX IF NOT EXISTS decision_conversation_position
    ON decision_conversation_events (position)`);
  await db.query(`CREATE TABLE IF NOT EXISTS decision_conversation_coverage (
    silo TEXT NOT NULL, conversation_id TEXT NOT NULL, event_count BIGINT NOT NULL,
    position BIGINT NOT NULL, PRIMARY KEY (silo, conversation_id))`);
  await db.query(`CREATE INDEX IF NOT EXISTS decision_conversation_turn
    ON decision_conversation_events (silo, conversation_id, turn_id, position)`);
  await db.query(`CREATE INDEX IF NOT EXISTS decision_conversation_type
    ON decision_conversation_events (silo, conversation_id, type, position)`);
  await db.query(`CREATE INDEX IF NOT EXISTS decision_conversation_event
    ON decision_conversation_events (silo, conversation_id, event_id)`);
}

/**
 * Index one event in the same transaction as the chat tables. Call it for every event, including
 * those outside chats, because the reader checks that no position is missing.
 */
export async function indexDecisionConversationEvent(db: Query, event: EventEnvelope,
  position: number) {
  const { conversationId, turnId } = decisionIndexIdentity(event);
  await db.query(`INSERT INTO decision_conversation_events VALUES ($1,$2,$3,$4,$5,$6)`,
    [event.silo, conversationId, position, event.id, event.type, turnId]);
  if (conversationId === '') {
    return;
  }
  // Save the expected size independently so a missing refusal row cannot look complete.
  await db.query(`INSERT INTO decision_conversation_coverage VALUES ($1,$2,1,$3)
    ON CONFLICT (silo, conversation_id) DO UPDATE
      SET event_count=decision_conversation_coverage.event_count+1, position=$3`,
  [event.silo, conversationId, position]);
}

/** Find the chat and turn for an event. Leave both empty if it does not belong to a chat. */
function decisionIndexIdentity(event: EventEnvelope) {
  // Keep every global position, including events outside conversations, so a
  // checkpoint can prove a complete prefix rather than just a consistent count.
  const outside = { conversationId: '', turnId: null };
  const prefix = event.subject.startsWith('conversation-')
    ? 'conversation-' : 'participation-';
  const conversationId = event.subject.slice(prefix.length);
  const subject = `conversation-${conversationId}`;
  if (!matchesConversationRead(event, subject)) {
    return outside;
  }
  const fieldsSchema = z.record(z.string(), z.unknown());
  const fields = fieldsSchema.parse(event.data);
  const turnId = typeof fields['turnId'] === 'string' ? fields['turnId'] : null;
  return { conversationId, turnId };
}

/** Say which facts a decision needs and how far back it may rely on them. */
export type DecisionConversationLookup = {
  /** Limit the lookup to one installation. */
  silo: string;
  /** Name the chat in which the decision is needed. */
  conversationId: string;
  /** Name the turn that asked for the action. */
  turnId: string;
  /** List the event types to return for the whole chat. */
  metadataTypes: string[];
  /** List the event types where only the latest one matters. */
  latestTypes: string[];
  /** Stop the queries at this time, on the `performance.now()` clock. */
  deadline: number;
  /** Ignore events saved after this position in the event log. */
  head: number;
  /** List the event types to leave out of the turn, such as its output. */
  ignoredTypes: readonly string[];
};

/** Check index coverage before returning the facts needed for a conversation decision. */
export async function decisionConversationPositions(db: Query, lookup: DecisionConversationLookup) {
  const options = { deadline: lookup.deadline };
  const checkpoint = await db.query<{ sequence: string }>(
    'SELECT sequence FROM projection_checkpoints WHERE name = $1', ['conversations'], options);
  const checkpointPosition = Number(checkpoint.rows[0]?.sequence);
  const position = Math.min(checkpointPosition, lookup.head);
  if (!Number.isSafeInteger(position) || position <= 0) {
    throw new Error('Conversation projection unavailable');
  }
  await requireContiguousPositions(db, position, lookup.deadline);
  await requireCompleteDecisionIndex(db, lookup);
  const parameters = [lookup.silo, lookup.conversationId, position, lookup.turnId,
    lookup.metadataTypes, lookup.latestTypes, lookup.ignoredTypes];
  // Bound the ordered range to one type and end it at the covered position.
  // Ordering by type first lets even a missing type stop at the type index boundary.
  const result = await db.query<{ position: string; event_id: string; type: string }>(`
    SELECT position, event_id, type FROM decision_conversation_events
      WHERE silo=$1 AND conversation_id=$2 AND position <= $3
        AND ((turn_id=$4 AND NOT(type=ANY($7))) OR event_id=$4 OR type=ANY($5))
    UNION
    SELECT latest.position, latest.event_id, latest.type
      FROM unnest($6::text[]) AS requested(type)
      CROSS JOIN LATERAL (
        SELECT position, event_id, type FROM decision_conversation_events
          WHERE silo=$1 AND conversation_id=$2
            AND type >= requested.type AND (type, position) <= (requested.type, $3)
          ORDER BY type DESC, position DESC
          LIMIT 1
      ) latest
    ORDER BY position`, parameters, options);
  return { checkpointPosition, position, rows: result.rows };
}

/** Stop when the chat has fewer indexed events than were counted when they were saved. */
async function requireCompleteDecisionIndex(db: Query, lookup: DecisionConversationLookup) {
  const result = await db.query<{ expected: string; actual: string; position: string;
    latest: string | null }>(`SELECT coverage.event_count AS expected,
      coverage.position, count(events.position)::text AS actual,
      max(events.position)::text AS latest
    FROM decision_conversation_coverage coverage
    LEFT JOIN decision_conversation_events events
      USING (silo, conversation_id)
    WHERE coverage.silo=$1 AND coverage.conversation_id=$2
    GROUP BY coverage.event_count, coverage.position`,
  [lookup.silo, lookup.conversationId], { deadline: lookup.deadline });
  const counts = result.rows[0];
  if (!counts || counts.expected !== counts.actual || counts.position !== counts.latest) {
    throw new Error('Conversation index is incomplete; rebuild conversation history');
  }
}

/** Stop when any event up to this position is missing from the index. */
async function requireContiguousPositions(db: Query, position: number, deadline: number) {
  const result = await db.query<{ count: string; first: string | null }>(
    `SELECT count(*)::text AS count, min(position)::text AS first
      FROM decision_conversation_events WHERE position <= $1`, [position], { deadline });
  const proof = result.rows[0];
  // Unique integer positions, starting at one and ending at this bound, must
  // include every saved event when their count equals the bound.
  if (!proof || Number(proof.count) !== position || proof.first !== '1') {
    throw new Error('Conversation index is incomplete; rebuild conversation history');
  }
}
