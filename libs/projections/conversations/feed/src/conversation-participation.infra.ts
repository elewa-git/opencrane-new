/**
 * @file Keep track of who is in a chat, when it was last active and whether it is closed.
 *
 * The conversation projection calls these updates inside its own transaction.
 */
import {
  conversationParticipantIds,
  conversationCreatedDataSchema,
} from '@opencrane/events-conversations-membership';
import { ComputerReportType } from '@opencrane/events-conversations-reports';
import type { EventEnvelope } from '@opencrane/events-envelope/types';
import type { Query } from '@opencrane/projections/db';
import { ConversationMode } from '@opencrane/events-conversations/modes';
import {
  participantEventPrefix, ConversationEventType,
} from '@opencrane/events-conversations/names';

import type { FeedRow } from './models/feed-row.model.ts';
import type { ConversationActivity } from './models/conversation-activity.model.ts';

type SavedChat = Pick<FeedRow, 'data'>;

/** Refuse to create a chat twice or to change who is in a direct chat. */
export async function validateMode(db: Query, event: EventEnvelope, conversationId: string)
{
  const result = await db.query<SavedChat>(
    `SELECT data FROM conversation_feed
      WHERE silo = $1 AND conversation_id = $2 AND type = '${ConversationEventType.Created}'`,
    [event.silo, conversationId]);
  const original = result.rows[0];
  if (!original)
    return;
  const created = conversationCreatedDataSchema.parse(original.data);
  if (created.mode !== ConversationMode.Colleague) {
    if (event.type === ConversationEventType.Created)
      throw new Error('Conversation mode is immutable');
    return;
  }
  if (event.type !== ConversationEventType.MessagePosted &&
      event.type !== ConversationEventType.Closed) {
    throw new Error('Direct conversation is immutable');
  }
}

/**
 * Update the chat, its people and its last activity from one event. Throw when a person joins or
 * leaves a chat that this installation does not have.
 */
export async function foldConversation(db: Query, event: EventEnvelope,
  conversationId: string, position: number)
{
  if (event.type === ConversationEventType.Created) {
    const created = conversationCreatedDataSchema.parse(event.data);
    let groupId: string | undefined;
    let snapshot: number | undefined;
    if (created.mode === ConversationMode.Group) {
      groupId = created.groupId;
      snapshot = created.groupSnapshotPosition;
    }
    const values = [event.silo, conversationId, created.mode, created.createdBy,
      groupId ?? null, snapshot ?? null, false, position, position];
    await db.query(`INSERT INTO conversations
      (silo, conversation_id, mode, created_by, group_id, group_snapshot_position,
        closed, position, latest_activity) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`, values);
    const participantIds = conversationParticipantIds(created);
    for (const participantId of participantIds) {
      await startParticipant(db, event, conversationId, participantId, position);
    }
    return;
  }
  const state = await db.query<ConversationActivity>(
    `SELECT closed, latest_activity, closed_event_id, closed_position, closed_by, closed_at
      FROM conversations WHERE silo = $1 AND conversation_id = $2`,
    [event.silo, conversationId]);
  const conversation = state.rows[0];
  // Refuse participant events without creation in this silo, including foreign ids.
  if (event.type.startsWith(participantEventPrefix)) {
    if (!conversation)
      throw new Error('Missing conversation in silo');
    await foldParticipant(db, event, conversationId, position);
  }
  if (!conversation)
    return;
  foldActivity(conversation, event, position);
  if (conversation.latest_activity === String(position)) {
    await db.query(`UPDATE conversation_participants SET latest_activity = $3
      WHERE silo = $1 AND conversation_id = $2 AND end_position IS NULL`,
    [event.silo, conversationId, position]);
  }
  const values = [event.silo, conversationId, conversation.closed, position,
    conversation.latest_activity, conversation.closed_event_id, conversation.closed_position,
    conversation.closed_by, conversation.closed_at];
  await db.query(`UPDATE conversations SET closed = $3, position = $4, latest_activity = $5,
      closed_event_id = $6, closed_position = $7, closed_by = $8, closed_at = $9
    WHERE silo = $1 AND conversation_id = $2`, values);
}

/** Move the last activity forward, or record who closed the chat and when. */
function foldActivity(state: ConversationActivity, event: EventEnvelope, position: number): void
{
  // Keep the first close and the last visible message even when reports arrive later.
  if (state.closed)
    return;
  if (event.type === ConversationEventType.MessagePosted ||
      event.type === ComputerReportType.MessageCompleted) {
    state.latest_activity = String(position);
  }
  if (event.type !== ConversationEventType.Closed)
    return;
  if (typeof event.data !== 'object' || event.data === null) {
    throw new Error('Invalid conversation close');
  }
  const closedBy = event.data['closedBy'];
  if (typeof closedBy !== 'string')
    throw new Error('Invalid closing person');
  state.closed = true;
  state.latest_activity = String(position);
  state.closed_event_id = event.id;
  state.closed_position = String(position);
  state.closed_by = closedBy;
  state.closed_at = event.time;
}

/** Record when a person joined and what activity should count for them. */
async function startParticipant(db: Query, event: EventEnvelope,
  conversationId: string, participantId: string, position: number)
{
  // Start ordinary late joins without activity from before they could read the chat.
  let latestActivity = 0;
  if (event.type === ConversationEventType.Created)
    latestActivity = position;
  if (typeof event.data === 'object' && event.data !== null && 'contextKind' in event.data) {
    const result = await db.query<{ latest_activity: string }>(
      'SELECT latest_activity FROM conversations WHERE silo = $1 AND conversation_id = $2',
      [event.silo, conversationId]);
    latestActivity = Number(result.rows[0]?.latest_activity ?? position);
  }
  await db.query(`INSERT INTO conversation_participants
    VALUES ($1,$2,$3,$4,$5,NULL,NULL,$6)`,
    [event.silo, conversationId, participantId, position, event.id, latestActivity]);
}

/** Hold the database column that names a person in the chat. */
type ParticipantRow = { participant_id: string };

/**
 * Start or end a person’s time in the chat. Ignore a repeated change, and throw when the chat is
 * full.
 */
async function foldParticipant(db: Query, event: EventEnvelope,
  conversationId: string, position: number)
{
  if (typeof event.data !== 'object' || event.data === null) {
    throw new Error('Invalid participant data');
  }
  const participantId = event.data['participantId'];
  if (typeof participantId !== 'string')
    throw new Error('Invalid participant id');
  const current = await db.query<ParticipantRow>(
    `SELECT participant_id FROM conversation_participants
      WHERE silo = $1 AND conversation_id = $2 AND end_position IS NULL`,
    [event.silo, conversationId]);
  /** Check whether the person is already in the chat. */
  function matchesParticipant(row: ParticipantRow)
  {
    return row.participant_id === participantId;
  }
  const active = current.rows.some(matchesParticipant);
  if (event.type === ConversationEventType.ParticipantAdded && !active) {
    if (current.rows.length >= 97)
      throw new Error('Conversation participant limit');
    await startParticipant(db, event, conversationId, participantId, position);
  }
  if (event.type === ConversationEventType.ParticipantRemoved && active) {
    // End this interval exclusively. A later join must start a separate interval.
    await db.query(`UPDATE conversation_participants SET end_position = $4, end_event_id = $5
      WHERE silo = $1 AND conversation_id = $2 AND participant_id = $3 AND end_position IS NULL`,
    [event.silo, conversationId, participantId, position, event.id]);
  }
}
