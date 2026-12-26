/** @file Seed the saved chat and its projection for long approval and decision checks. */

import { expect } from 'vitest';
import { envelope } from '@opencrane/event-store/model-event';
import { history } from '@opencrane/event-store/event-history';
import { messagePostedDataSchema } from '@opencrane/events-conversations-turns/messages';
import type { MessagePostedData } from '@opencrane/events-conversations-turns/messages.types';
import { MessageContentType } from '@opencrane/events-conversations-turns/fields';
import { PrincipalKind } from '@opencrane/events-envelope';
import { ConversationEventType } from '@opencrane/events-conversations/names';
import type { ApprovalFixture } from './approval-fixture.types.ts';

const defaultMessageCount = 5_000;
const savedMessageName = 'message.posted';

/** Use real message events so a slow history read would exceed the access deadline. */
export async function seedLongConversation(setup: ApprovalFixture, messageCount = defaultMessageCount)
{
  const messages: ReturnType<typeof envelope>[] = [];
  for (let index = 0; index < messageCount; index++) {
    const data = {
      conversationId: 'conversation',
      authorId: 'alice',
      authorKind: PrincipalKind.Human,
      contentType: MessageContentType.Text,
      utterance: 'Earlier message',
    };
    const message = envelope(
      'test', 'conversation-conversation', ConversationEventType.MessagePosted, data,
    );
    messages.push(message);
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
  // The measured decision still reads real NATS events.
  /** Insert the earlier messages and their checkpoint in the same transaction. */
  async function saveProjection(tx: Parameters<Parameters<typeof setup.db.transaction>[0]>[0])
  {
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
    const checkpoint = expect(saved.rows);
    checkpoint.toHaveLength(1);
  }

  await setup.db.transaction(saveProjection);
}

/** Require approval for a new call and ensure none of the earlier messages disappeared. */
export async function prepareLongConversation(setup: ApprovalFixture)
{
  const headers = await seedLongConversation(setup);
  const response = await setup.call(undefined, headers);
  const refused = expect(response.status, response.text);
  refused.toBe(403);
  const rows = await history(setup.nats.store, 'conversation-conversation', 'test');

  /** Count the expected message name independently of the event catalogue. */
  function isMessage(row: typeof rows[number])
  {
    return row.event.type === savedMessageName;
  }
  const savedMessages = rows.filter(isMessage);
  const retained = expect(savedMessages);
  retained.toHaveLength(defaultMessageCount);
}
