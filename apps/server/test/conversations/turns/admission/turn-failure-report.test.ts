import { expect, it } from 'vitest';
import { natsFixture } from '@opencrane/event-store/testing';
import { chatCommand, chatHistory } from '@opencrane/conversations/commands';
import { recordReport } from '../../../../src/chat/reports/reports.ts';

async function recordsModelFailure(reason: string) {
  const nats = await natsFixture();
  try {
    const person = { silo: 'test', memberId: 'alice' };
    const create = { id: 'create', conversationId: 'chat', assistantId: 'assistant' };
    await chatCommand(nats.store, person, create);
    const message = { id: 'message', conversationId: 'chat', text: 'Make a slide deck' };
    await chatCommand(nats.store, person, message);
    const context = { silo: 'test', computerId: 'computer', assistantId: 'assistant' };
    const report = { sequence: 1, conversationId: 'chat', turnId: 'message',
      assistantId: 'assistant', type: 'agent.turn_failed', reason };
    expect(await recordReport(nats.store, context, report)).toBe('recorded');
    expect(await recordReport(nats.store, context, report)).toBe('duplicate');
    const rows = await chatHistory(nats.store, 'test', 'chat');
    expect(rows.at(-1)?.event).toMatchObject({ type: 'agent.turn_failed',
      data: { conversationId: 'chat', turnId: 'message', reason } });
    const unsafeReport = { ...report, sequence: 2, error: 'Private provider error text' };
    await expect(recordReport(nats.store, context, unsafeReport)).rejects.toThrow();
  } finally {
    await nats.close();
  }
}

it.each(['model_output_limit', 'model_access_refused'])(
  'records and replays %s without accepting raw errors', recordsModelFailure);
