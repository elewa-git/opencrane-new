/**
 * @file Read saved chat history and the lists of chats.
 *
 * The server and workers call these queries. Callers must check access first, because a query
 * checks only the installation and any member id it is given.
 */
import { conversationCreatedDataSchema } from '@opencrane/events-conversations-membership';
import { FileEventType } from '@opencrane/events-files/names';
import { messagePostedDataSchema } from '@opencrane/events-conversations-turns/messages';
import type { Query } from '@opencrane/projections/db';

import type { FeedRow } from './models/feed-row.model.ts';

/**
 * Return up to 100 visible entries after `since`, oldest first. The reply also gives the last saved
 * position, so the caller knows whether to ask again.
 */
export async function readConversation(db: Query, silo: string, conversationId: string, since = 0) {
  const deadline = performance.now() + 10_000;
  // Read the boundary and close together. Later appends belong to the next request.
  const metadata = await db.query<{ position: string | null; closed_position: string | null;
    generation: string | null }>(
    `SELECT (SELECT max(position) FROM conversation_feed
        WHERE silo=$1 AND conversation_id=$2) AS position,
      (SELECT closed_position FROM conversations
        WHERE silo=$1 AND conversation_id=$2) AS closed_position,
      (SELECT generation FROM projection_generations WHERE name='conversations') AS generation`,
    [silo, conversationId]);
  const position = Number(metadata.rows[0]?.position ?? 0);
  const closedPosition = Number(metadata.rows[0]?.closed_position ?? 0);
  const rows: ReturnType<typeof displayRow>[] = [];
  let scannedPosition = since;
  while (scannedPosition < position && rows.length < 100) {
    const page = await db.query<FeedRow>(
      `SELECT * FROM conversation_feed WHERE silo = $1 AND conversation_id = $2
        AND position > $3 AND position <= $4 ORDER BY position LIMIT $5`,
      [silo, conversationId, scannedPosition, position, 100 - rows.length]);
    if (performance.now() >= deadline) throw new Error('Conversation history unavailable');
    if (!page.rows.length) break;
    for (const row of page.rows) {
      // Advance past hidden reports too, without changing a visible row's saved position.
      scannedPosition = Number(row.position);
      if (isHiddenConversationRow(row.type, row.data, scannedPosition, closedPosition)) continue;
      rows.push(displayRow(row));
    }
  }
  return { generation: Number(metadata.rows[0]?.generation ?? 0), position, rows };
}

/**
 * Return the latest turns before a position, with every report they contain. The caller passes the
 * position at which the person joined, so earlier entries stay hidden.
 */
export async function readConversationWindow(db: Query, silo: string, conversationId: string,
  limit: number, before?: number, firstPosition = 1) {
  const metadata = await db.query<{ position: string | null; closed_position: string | null;
    generation: string | null }>(
    `SELECT (SELECT max(position) FROM conversation_feed
        WHERE silo=$1 AND conversation_id=$2) AS position,
      (SELECT closed_position FROM conversations
        WHERE silo=$1 AND conversation_id=$2) AS closed_position,
      (SELECT generation FROM projection_generations WHERE name='conversations') AS generation`,
    [silo, conversationId]);
  const position = Number(metadata.rows[0]?.position ?? 0);
  const closedPosition = Number(metadata.rows[0]?.closed_position ?? 0);
  const window = await collectWindowRows(db, silo, conversationId, limit,
    Math.min(before ?? position + 1, position + 1), firstPosition, closedPosition);
  return { generation: Number(metadata.rows[0]?.generation ?? 0), position,
    rows: window.rows, before: window.before };
}

/** Read backwards until enough whole turns are found or ten seconds have passed. */
async function collectWindowRows(db: Query, silo: string, conversationId: string,
  limit: number, start: number, firstPosition: number, closedPosition: number) {
  const deadline = performance.now() + 10_000;
  const rows: ReturnType<typeof displayRow>[] = [];
  let cursor = start;
  let hasOlder = false;
  let turnCount = 0;
  while (cursor > firstPosition && !hasOlder) {
    const page = await db.query<FeedRow>(
      `SELECT * FROM conversation_feed WHERE silo = $1 AND conversation_id = $2
        AND position < $3 AND position >= $4 ORDER BY position DESC LIMIT 100`,
      [silo, conversationId, cursor, firstPosition]);
    if (performance.now() >= deadline) throw new Error('Conversation history unavailable');
    if (!page.rows.length) break;
    for (const row of page.rows) {
      cursor = Number(row.position);
      if (isHiddenConversationRow(row.type, row.data, cursor, closedPosition)) continue;
      // Stop before the preceding turn, so every report has its starting post.
      if (turnCount === limit) {
        hasOlder = true;
        break;
      }
      rows.push(displayRow(row));
      if (row.type === 'message.posted') turnCount += 1;
    }
  }
  rows.reverse();
  return { rows, before: hasOlder ? rows[0]?.position ?? null : null };
}

/** Hide internal records and freeze automated output after the conversation closes. */
export function isHiddenConversationRow(type: string, data: unknown, position: number,
  closedPosition: number) {
  // Skip internal rows saved by older workers so history stays readable before a rebuild.
  if (type === FileEventType.PublicationStarted)
    return true;
  if (closedPosition === 0 || position <= closedPosition) return false;
  // Keep human posts that were saved after close, but freeze all other displayed output.
  if (type !== 'message.posted') return true;
  const post = messagePostedDataSchema.safeParse(data);
  return !post.success || post.data.authorKind !== 'human';
}

/** Give a saved row the field names that readers use. */
function displayRow(row: FeedRow) {
  return { position: Number(row.position), id: row.event_id, type: row.type,
    data: row.data, time: row.time };
}

/** List chats, newest first. Pass a member id to list only the chats that person is in now. */
export async function listConversations(db: Query, silo: string, memberId?: string) {
  const rows = await db.query<{ conversation_id: string; data: unknown; time: string;
    kind: 'personal' | 'team' | null }>(
    `SELECT f.conversation_id, f.data, f.time, c.kind FROM conversation_feed f
      LEFT JOIN computers c ON c.silo = f.silo AND c.assistant_id = f.data->>'assistantId'
      WHERE f.silo = $1 AND f.type = 'conversation.created'
        AND ($2::text IS NULL OR EXISTS (SELECT 1 FROM conversation_participants p
          WHERE p.silo = f.silo AND p.conversation_id = f.conversation_id
            AND p.participant_id = $2 AND p.end_position IS NULL))
      ORDER BY f.position DESC`, [silo, memberId ?? null]);
  /** Combine the creation details with the kind of assistant. */
  function conversationRow(row: (typeof rows.rows)[number]) {
    const data = conversationCreatedDataSchema.parse(row.data);
    return { ...data, conversationId: row.conversation_id, createdAt: row.time,
      assistantKind: row.kind ?? undefined };
  }
  return rows.rows.map(conversationRow);
}

/**
 * List the chats that still need work. Closed agent chats stay in the list until their saved work
 * is finished.
 */
export async function listOpenConversations(db: Query, silo: string) {
  const rows = await db.query<{
    conversation_id: string; type: string; data: unknown; time: string;
  }>(
    `SELECT conversation_id, type, data, time FROM conversation_feed
      WHERE silo = $1 AND type IN ('conversation.created', 'conversation.closed')`, [silo]);
  const closed = new Set<string>();
  const created = new Map<string, { data: unknown; time: string }>();
  for (const row of rows.rows) {
    if (row.type === 'conversation.closed') {
      closed.add(row.conversation_id);
      continue;
    }
    created.set(row.conversation_id, { data: row.data, time: row.time });
  }
  const sessions = [];
  for (const [conversationId, row] of created) {
    const data = conversationCreatedDataSchema.parse(row.data);
    // Keep closed agent chats available to the bridge until their saved work is settled.
    if (closed.has(conversationId) && data.mode !== 'agent_session') continue;
    sessions.push({ ...data, conversationId, createdAt: row.time });
  }
  return sessions;
}
