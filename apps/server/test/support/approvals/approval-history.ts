/** @file Seed the saved chat and its projection for long approval and decision checks. */

import { expect } from 'vitest';
import { envelope, history } from '@opencrane/event-store';
import { messagePostedDataSchema } from '@opencrane/events-conversations-turns/messages';
import type { MessagePostedData } from '@opencrane/events-conversations-turns/messages.types';
import type { ApprovalFixture } from './approval-fixture.types.ts';

/** Use real message events so a slow history read would exceed the access deadline. */
export async function seedLongConversation(setup: ApprovalFixture, messageCount = 5000)
{
  const messages: ReturnType<typeof envelope>[] = [];
  for (let index = 0; index < messageCount; index++) {
    const data = { conversationId: 'conversation', authorId: 'alice', authorKind: 'human',
      contentType: 'text', utterance: 'Earlier message' };
    messages.push(envelope('test', 'conversation-conversation', 'message.posted', data));
  }
  await setup.nats.seed(messages);
  await seedMessageProjection(setup, messages);
  const turn = { assistantId: 'assistant', computerId: 'computer',
    conversationId: 'conversation', turnId: 'long-turn', threadId: 'thread',
    requesterId: 'alice', task: 'chat_turn', payingGroupId: 'personal-default' };
  await setup.append('computer-assistant', 'computer.turn_started', turn);
  const started = { conversationId: 'conversation', assistantId: 'assistant',
    turnId: 'long-turn' };
  await setup.append('conversation-conversation', 'agent.turn_started', started);
  const claims = { ...setup.t, turn: 'long-turn' };
  const token = await setup.sign(claims, 'decision-service');
  const headers = { 'x-turn-token': token };
  return headers;
}

/** Match the saved events when preparing the conversation for a decision. */
async function seedMessageProjection(
  setup: ApprovalFixture,
  messages: ReturnType<typeof envelope>[],
)
{
  const throughPosition = await setup.nats.store.head();
  const fromPosition = throughPosition - messages.length;
  const rows: { position: number; event_id: string; type: string;
    data: MessagePostedData; time: string }[] = [];
  for (const [index, event] of messages.entries()) {
    const data = messagePostedDataSchema.parse(event.data);
    const row = { position: fromPosition + index + 1, event_id: event.id,
      type: event.type, data, time: event.time };
    rows.push(row);
  }
  // Seed identical earlier messages in bulk. The measured decision still reads real NATS events.
  // Keep these fixture tables and their position together, as the projection runner does.
  async function saveProjection(tx: Parameters<Parameters<typeof setup.db.transaction>[0]>[0]) {
    const parameters = [JSON.stringify(rows)];
    await tx.query(`INSERT INTO conversation_feed
      SELECT 'test', 'conversation', position, event_id, type, data, time
      FROM jsonb_to_recordset($1::jsonb)
        AS row(position BIGINT, event_id TEXT, type TEXT, data JSONB, time TEXT)`, parameters);
    await tx.query(`INSERT INTO decision_conversation_events
      SELECT 'test', 'conversation', position, event_id, type, NULL
      FROM jsonb_to_recordset($1::jsonb) AS row(position BIGINT, event_id TEXT, type TEXT)`,
    parameters);
    await tx.query(`UPDATE decision_conversation_coverage
      SET event_count=event_count+$1, position=$2
      WHERE silo='test' AND conversation_id='conversation'`,
    [messages.length, throughPosition]);
    await tx.query(`INSERT INTO projection_events
      SELECT 'conversations', event_id FROM jsonb_to_recordset($1::jsonb)
        AS row(event_id TEXT)`, parameters);
    const saved = await tx.query(`UPDATE projection_checkpoints SET sequence=$1
      WHERE name='conversations' AND sequence=$2 RETURNING sequence`,
    [throughPosition, fromPosition]);
    expect(saved.rows).toHaveLength(1);
  }
  await setup.db.transaction(saveProjection);
}

export async function prepareLongConversation(setup: ApprovalFixture) {
  const headers = await seedLongConversation(setup);
  const response = await setup.call(undefined, headers);
  expect(response.status, response.text).toBe(403);
  const rows = await history(setup.nats.store, 'conversation-conversation', 'test');
  function isMessage(row: typeof rows[number]) {
    return row.event.type === 'message.posted';
  }
  const savedMessages = rows.filter(isMessage);
  expect(savedMessages).toHaveLength(5000);
}
