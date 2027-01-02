/**
 * @file Create the chat tables, or stop when older tables need a rebuild first.
 *
 * Tables from an earlier version can lack facts that only the event log still holds. Startup stops
 * with instructions for the operator instead of serving incomplete chats.
 */
import { ConversationEventType } from '@opencrane/events-conversations/names';
import { ComputerReportType } from '@opencrane/events-conversations-reports';
import type { Query } from '@opencrane/projections/db';
import { createConversationListState } from '@opencrane/projections-conversations-preferences';
import { createDecisionConversationIndex } from '@opencrane/projections-conversations-decisions';

/** Stop when existing chats have no index for permission decisions. */
export async function requireDecisionIndexReplay(db: Query)
{
  const result = await db.query<{ present: string | null; coverage: string | null; feed: string | null; sequence: string }>(`
    SELECT to_regclass('decision_conversation_events')::text AS present,
      to_regclass('decision_conversation_coverage')::text AS coverage,
      to_regclass('conversation_feed')::text AS feed, sequence
      FROM projection_checkpoints WHERE name='conversations'`);
  const saved = result.rows[0];
  if (saved?.feed && (!saved.present || !saved.coverage) && Number(saved.sequence) > 0) {
    throw new Error('Conversation tables need rebuilding. Stop conversation readers and workers, '
      + 'then run npm run replay -- conversations --confirm-conversations-stopped');
  }
}

/** Stop when existing tables lack the close or activity columns. */
export async function requireActivityReplay(db: Query): Promise<void>
{
  const result = await db.query<{ name: string | null }>(
    "SELECT to_regclass('conversations')::text AS name");
  const table = result.rows[0];
  if (!table?.name)
    return;
  const columns = await db.query<{ attname: string }>(`SELECT attname FROM pg_attribute
    WHERE attrelid = 'conversations'::regclass AND NOT attisdropped
      AND attname IN ('closed_event_id', 'closed_position', 'closed_by', 'closed_at')`);
  const participantColumns = await db.query(`SELECT attname FROM pg_attribute
    WHERE attrelid = to_regclass('conversation_participants') AND NOT attisdropped
      AND attname = 'latest_activity'`);
  if (columns.rows.length !== 4 || participantColumns.rows.length !== 1) {
    throw new Error('Conversation tables need rebuilding. Stop conversation readers and workers, '
      + 'then run npm run replay -- conversations --confirm-conversations-stopped');
  }
}

/** Stop when older join and leave events have not been given their own table. */
export async function requireLegacyReplay(db: Query)
{
  const result = await db.query<{ feed: string | null; legacy: string | null }>(
    `SELECT to_regclass('conversation_feed')::text AS feed,
      to_regclass('conversation_legacy_participation')::text AS legacy`);
  const tables = result.rows[0];
  if (!tables?.feed || tables.legacy)
    return;
  const saved = await db.query<{ position: string }>(
    `SELECT position FROM conversation_feed
      WHERE type IN ('${ConversationEventType.ParticipantAdded}', '${ConversationEventType.ParticipantRemoved}') LIMIT 1`);
  if (saved.rows.length) {
    throw new Error('Conversation tables need rebuilding. Stop conversation readers and workers, '
      + 'then run npm run replay -- conversations --confirm-conversations-stopped');
  }
}

/** Create the chat tables and indexes that are missing. */
export async function createConversationTables(db: Query): Promise<void>
{
  await createDecisionConversationIndex(db);
  await db.query(`CREATE TABLE IF NOT EXISTS conversation_feed (
    silo TEXT NOT NULL, conversation_id TEXT NOT NULL, position BIGINT NOT NULL,
    event_id TEXT NOT NULL, type TEXT NOT NULL, data JSONB NOT NULL, time TEXT NOT NULL,
    PRIMARY KEY (silo, conversation_id, position))`);
  await createParticipationTables(db);
  await createConversationListState(db);
  await db.query(`CREATE TABLE IF NOT EXISTS conversation_legacy_participation (
    silo TEXT NOT NULL, conversation_id TEXT NOT NULL, position BIGINT NOT NULL,
    event_id TEXT NOT NULL, PRIMARY KEY (silo, conversation_id, position))`);
  await db.query(`CREATE INDEX IF NOT EXISTS conversation_feed_silo_type
    ON conversation_feed (silo, type)`);
  await db.query(`CREATE INDEX IF NOT EXISTS conversation_feed_message_event
    ON conversation_feed (silo, conversation_id, event_id) WHERE type='${ConversationEventType.MessagePosted}'`);
  await db.query(`CREATE INDEX IF NOT EXISTS conversation_feed_message_reply
    ON conversation_feed (silo, conversation_id, (data->>'messageId'))
    WHERE type='${ComputerReportType.MessageCompleted}'`);
  await db.query(`CREATE INDEX IF NOT EXISTS conversation_feed_participation
    ON conversation_feed (silo, conversation_id, position)
    WHERE type IN ('${ConversationEventType.ParticipantAdded}', '${ConversationEventType.ParticipantRemoved}')`);
}

/** Stop when saved chats have no matching chat or participant rows. */
export async function refuseMissingParticipation(db: Query): Promise<void>
{
  const result = await db.query<{ has_creations: boolean; has_conversations: boolean;
    has_participants: boolean }>(`SELECT
      EXISTS (SELECT 1 FROM conversation_feed WHERE type = '${ConversationEventType.Created}') AS has_creations,
      EXISTS (SELECT 1 FROM conversations) AS has_conversations,
      EXISTS (SELECT 1 FROM conversation_participants) AS has_participants`);
  const state = result.rows[0];
  if (state?.has_creations && (!state.has_conversations || !state.has_participants)) {
    throw new Error('Conversation tables need rebuilding. Stop conversation readers and workers, '
      + 'then run npm run replay -- conversations --confirm-conversations-stopped');
  }
}

/** Create the tables that say who is in each chat and whether it is closed. */
async function createParticipationTables(db: Query) {
  await db.query(`CREATE TABLE IF NOT EXISTS conversations (
    silo TEXT NOT NULL, conversation_id TEXT NOT NULL, mode TEXT NOT NULL,
    created_by TEXT NOT NULL, group_id TEXT, group_snapshot_position BIGINT,
    closed BOOLEAN NOT NULL, position BIGINT NOT NULL, latest_activity BIGINT NOT NULL,
    closed_event_id TEXT, closed_position BIGINT, closed_by TEXT, closed_at TEXT,
    PRIMARY KEY (silo, conversation_id))`);
  await db.query(`CREATE TABLE IF NOT EXISTS conversation_participants (
    silo TEXT NOT NULL, conversation_id TEXT NOT NULL, participant_id TEXT NOT NULL,
    join_position BIGINT NOT NULL, join_event_id TEXT NOT NULL,
    end_position BIGINT, end_event_id TEXT, latest_activity BIGINT NOT NULL,
    PRIMARY KEY (silo, conversation_id, participant_id, join_position))`);
  await db.query(`CREATE UNIQUE INDEX IF NOT EXISTS conversation_participants_current
    ON conversation_participants (silo, conversation_id, participant_id)
    WHERE end_position IS NULL`);
  await db.query(`CREATE INDEX IF NOT EXISTS conversation_participants_activity
    ON conversation_participants (silo, participant_id, latest_activity DESC, join_position DESC)
    WHERE end_position IS NULL`);
}
