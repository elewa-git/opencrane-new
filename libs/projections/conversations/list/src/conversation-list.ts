/** @file Find possible conversation rows and track changes to the ones Server may show. */
import { z } from 'zod';

import type { AssistantKind } from '@opencrane/events-agents/kinds';
import { ConversationEventType } from '@opencrane/events-conversations/names';
import { conversationCreatedDataSchema } from '@opencrane/events-conversations-membership';
import type { ListState } from '@opencrane/projections-conversations-preferences/types';
import type { Query } from '@opencrane/projections/db';

type ParticipationRow = {
  conversation_id: string;
  data: z.input<typeof conversationCreatedDataSchema>;
  time: string;
  kind: typeof AssistantKind[keyof typeof AssistantKind] | null;
  join_event_id: string;
  state: ListState | null;
  latest_activity: string;
  join_position: string;
  joined_at: string;
  participation_position: string;
};

type Candidate = Awaited<ReturnType<typeof conversationListCandidates>>[number];

/**
 * Include activity and archive positions so stale pages cannot be reused.
 * Supply only the candidates Server has authorised for this person.
 */
export async function conversationListRevision(db: Query, candidates: Candidate[])
{
  const result = await db.query<{ generation: string }>(
    "SELECT generation FROM projection_generations WHERE name='conversations'");
  const generation = result.rows[0]?.generation;
  if (generation === undefined)
    throw new Error('Conversation list unavailable');

  /** Keep a read receipt from invalidating an otherwise unchanged page. */
  function visibleRevision(candidate: Candidate)
  {
    const state = listStateSchema.parse(candidate.state);
    return [candidate.conversation.conversationId, candidate.scanPosition,
      candidate.joinEventId, candidate.participationPosition, state?.archivePosition ?? 0];
  }
  const visible = candidates.map(visibleRevision);
  return JSON.stringify([generation, visible]);
}

const position = z.int();
const archivePosition = position.nonnegative();
const archiveChoice = z.object({ archived: z.boolean(), archivePosition });
const listStateSchema = archiveChoice.nullable();

/** A full scan may omit older chats. Server must refuse an incomplete page at this limit. */
export const conversationListScanLimit = 100;

// Only these fixed event names and the scan limit belong in the statement.
// The caller's installation and member ID stay in the parameter list.
const candidateQuery = `SELECT p.conversation_id, f.data, f.time, c.kind, p.join_event_id, s.state,
        p.latest_activity, p.join_position, joined.time AS joined_at,
        COALESCE(changed.position, f.position) AS participation_position
      FROM conversation_participants p
      JOIN conversation_feed f ON f.silo=p.silo AND f.conversation_id=p.conversation_id
        AND f.type='${ConversationEventType.Created}'
      JOIN conversation_feed joined ON joined.silo=p.silo
        AND joined.conversation_id=p.conversation_id AND joined.position=p.join_position
      LEFT JOIN LATERAL (SELECT position FROM conversation_feed
        WHERE silo=p.silo AND conversation_id=p.conversation_id
          AND type IN ('${ConversationEventType.ParticipantAdded}', '${ConversationEventType.ParticipantRemoved}')
        ORDER BY position DESC LIMIT 1) changed ON true
      LEFT JOIN computers c ON c.silo=f.silo AND c.assistant_id=f.data->>'assistantId'
      LEFT JOIN conversation_list_state s ON s.silo=p.silo AND s.member_id=p.participant_id
        AND s.conversation_id=p.conversation_id AND s.join_event_id=p.join_event_id
      WHERE p.silo=$1 AND p.participant_id=$2 AND p.end_position IS NULL
      ORDER BY p.latest_activity DESC, p.join_position DESC LIMIT ${conversationListScanLimit}`;

/** Read current joins for Server to authorise before using their details. */
export async function conversationListCandidates(db: Query, silo: string, memberId: string)
{
  const result = await db.query<ParticipationRow>(candidateQuery, [silo, memberId]);

  /** Check creation details and preserve both ordering positions supplied by PostgreSQL. */
  function candidate(row: ParticipationRow)
  {
    const data = conversationCreatedDataSchema.parse(row.data);
    const conversation = { ...data, conversationId: row.conversation_id, createdAt: row.time,
      assistantKind: row.kind ?? undefined };
    const scanPosition: [number, number] = [Number(row.latest_activity), Number(row.join_position)];
    return { conversation, joinEventId: row.join_event_id, state: row.state, scanPosition,
      joinedAt: row.joined_at, participationPosition: Number(row.participation_position) };
  }
  return result.rows.map(candidate);
}
