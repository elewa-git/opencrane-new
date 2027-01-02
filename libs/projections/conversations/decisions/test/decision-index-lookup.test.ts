import { expect, it } from 'vitest';
import { createLogger } from '@opencrane/observability';
import { conversations } from '@opencrane/projections-conversations-feed';
import {
  decisionConversationPositions, type DecisionConversationLookup,
} from '../src/decision-conversation-index.ts';
import { ProjectionRunner } from '@opencrane/projections/runner';
import type { EventSource } from '@opencrane/projections/models/event-source';
import type { Db, Query } from '@opencrane/projections/db';
import { database } from '@opencrane/projections-database/testing';

const emptySource: EventSource = {
  head() {
    throw new Error('This index fixture contains saved rows and does not read an event source');
  },
  subscribe() {
    throw new Error('This index fixture contains saved rows and does not subscribe');
  },
};

async function initialiseIndex(db: Db) {
  const logger = createLogger('decision-index-lookup', { level: 'silent' });
  const runner = new ProjectionRunner(db, emptySource, logger);
  await runner.initialise(conversations);
}

async function saveCheckpoint(db: Query, position: number) {
  await db.query('UPDATE projection_checkpoints SET sequence = $1 WHERE name = $2',
    [position, conversations.name]);
}

function lookupAt(head: number): DecisionConversationLookup {
  return {
    silo: 'test',
    conversationId: 'chat',
    turnId: 'queued-message',
    metadataTypes: ['conversation.created', 'conversation.closed'],
    latestTypes: ['message.posted', 'agent.turn_stopped', 'agent.turn_started', 'message.posted'],
    ignoredTypes: ['agent.message_delta'],
    deadline: performance.now() + 10_000,
    head,
  };
}

async function saveLongHistory(db: Query, length: number) {
  // Fill the real index in one write so event delivery does not dominate this read test.
  await db.query(`INSERT INTO decision_conversation_events
    SELECT 'test', 'chat', position,
      CASE WHEN position = $1 THEN 'queued-message' ELSE 'event-' || position END,
      CASE
        WHEN position = 1 THEN 'conversation.created'
        WHEN position = $1 OR position % 3 = 0 THEN 'message.posted'
        WHEN position % 3 = 1 THEN 'agent.turn_started'
        ELSE 'agent.message_delta'
      END, 'earlier-turn'
    FROM generate_series(1, $1::integer) AS history(position)`, [length]);
  await db.query("INSERT INTO decision_conversation_coverage VALUES ('test', 'chat', $1, $1)",
    [length]);
  await saveCheckpoint(db, length);
  await db.query('ANALYZE decision_conversation_events');
}

type ExplainResult = {
  'QUERY PLAN': { Plan: { 'Shared Hit Blocks': number; 'Shared Read Blocks': number } }[];
};

async function keepsLongHistoryReadsSmall() {
  const storage = await database('pg');
  try {
    const db = storage.db;
    await initialiseIndex(db);
    await saveLongHistory(db, 75_000);
    const lookup = lookupAt(75_000);
    let sharedBlocks: number | undefined;

    async function query<Row extends Record<string, unknown>>(sql: string, values?: unknown[],
      options?: { deadline: number }) {
      expect(options?.deadline).toBe(lookup.deadline);
      const result = await db.query<Row>(sql, values, options);
      const firstRow = result.rows[0];
      if (firstRow && Object.hasOwn(firstRow, 'event_id')) {
        // Measure only fact selection. The separate coverage checks still count history.
        const explained = await db.query<ExplainResult>(
          `EXPLAIN (ANALYZE, BUFFERS, TIMING OFF, FORMAT JSON) ${sql}`, values);
        const plan = explained.rows[0]?.['QUERY PLAN'][0]?.Plan;
        if (!plan) throw new Error('PostgreSQL did not return a fact selection plan');
        sharedBlocks = plan['Shared Hit Blocks'] + plan['Shared Read Blocks'];
      }
      return result;
    }

    const result = await decisionConversationPositions({ query }, lookup);
    expect(result).toEqual({
      checkpointPosition: 75_000,
      position: 75_000,
      rows: [
        { position: '1', event_id: 'event-1', type: 'conversation.created' },
        { position: '74998', event_id: 'event-74998', type: 'agent.turn_started' },
        { position: '75000', event_id: 'queued-message', type: 'message.posted' },
      ],
    });
    expect(sharedBlocks).toBeLessThan(128);
  } finally {
    await storage.close();
  }
}
it('reads the latest facts of a long conversation with bounded database work',
  keepsLongHistoryReadsSmall);

async function saveSelectionHistory(db: Query) {
  await db.query(`INSERT INTO decision_conversation_events VALUES
    ('test', 'chat', 1, 'creation', 'conversation.created', NULL),
    ('test', 'chat', 2, 'old-message', 'message.posted', NULL),
    ('test', 'chat', 3, 'old-turn', 'agent.turn_started', 'old-turn'),
    ('test', 'chat', 4, 'older-report', 'agent.message_delta', 'old-turn'),
    ('test', 'chat', 5, 'close', 'conversation.closed', NULL),
    ('test', 'chat', 6, 'queued-message', 'message.posted', NULL),
    ('test', 'chat', 7, 'current-turn', 'agent.turn_started', 'queued-message'),
    ('test', 'chat', 8, 'current-report', 'agent.message_delta', 'queued-message'),
    ('test', 'chat', 9, 'current-stop', 'agent.turn_stopped', 'queued-message'),
    ('test', 'chat', 10, 'latest-message', 'message.posted', NULL),
    ('test', 'chat', 11, 'latest-turn', 'agent.turn_started', 'latest-turn'),
    ('test', 'other-chat', 12, 'other-chat-turn', 'agent.turn_started', 'foreign-turn'),
    ('other', 'chat', 13, 'other-silo-message', 'message.posted', NULL),
    ('test', 'chat', 14, 'later-message', 'message.posted', NULL),
    ('test', 'chat', 15, 'later-stop', 'agent.turn_stopped', 'later-turn'),
    ('test', 'chat', 16, 'later-turn', 'agent.turn_started', 'later-turn')`);
  await db.query("INSERT INTO decision_conversation_coverage VALUES ('test', 'chat', 14, 16)");
  await saveCheckpoint(db, 16);
}

function savedEventId(row: { event_id: string }) {
  return row.event_id;
}

async function selectsFactsAtCoveredPosition() {
  const storage = await database('pg');
  try {
    const db = storage.db;
    await initialiseIndex(db);
    await saveSelectionHistory(db);

    const atCapture = await decisionConversationPositions(db, lookupAt(13));
    expect(atCapture).toMatchObject({ checkpointPosition: 16, position: 13 });
    expect(atCapture.rows.map(savedEventId)).toEqual([
      'creation', 'close', 'queued-message', 'current-turn', 'current-stop',
      'latest-message', 'latest-turn',
    ]);

    const aheadOfProjection = await decisionConversationPositions(db, lookupAt(20));
    expect(aheadOfProjection).toMatchObject({ checkpointPosition: 16, position: 16 });
    expect(aheadOfProjection.rows.map(savedEventId)).toEqual([
      'creation', 'close', 'queued-message', 'current-turn', 'current-stop',
      'later-message', 'later-stop', 'later-turn',
    ]);

    const withoutLatest = await decisionConversationPositions(db,
      { ...lookupAt(13), latestTypes: [] });
    expect(withoutLatest.rows.map(savedEventId)).toEqual([
      'creation', 'close', 'queued-message', 'current-turn', 'current-stop',
    ]);

    // The prefix through the requested position is intact. The conversation's own
    // coverage still has to detect the missing later row before any facts are returned.
    await db.query('DELETE FROM decision_conversation_events WHERE position = 14');
    await expect(decisionConversationPositions(db, lookupAt(13)))
      .rejects.toThrow('Conversation index is incomplete');
  } finally {
    await storage.close();
  }
}
it('returns saved facts in order at the covered position and refuses missing rows',
  selectsFactsAtCoveredPosition);
