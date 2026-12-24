import { readConversationProse } from '@opencrane/events-conversations-prose';
import { z } from 'zod';
import { recordReport } from '../src/chat/reports.ts';
import { turnCommand } from '@opencrane/computers-lifecycle/turns';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { expect, it } from 'vitest';
import { natsFixture } from '@opencrane/event-store/testing';
import { chatCommand, chatHistory } from '@opencrane/conversations/commands';


it('records two direct participants, retries without duplicates and never admits an assistant turn', async () => {
  const nats = await natsFixture();
  const directory = await mkdtemp(`${tmpdir()}/direct-chat-`);
  try {


    const alice = { silo: 'test', memberId: 'alice' };
    const bob = { silo: 'test', memberId: 'bob' };
    const create = {
      id: 'create', conversationId: 'direct', mode: 'direct' as const, colleagueId: 'bob',
    };
    await expect(chatCommand(nats.store, alice, {
      ...create, id: 'self', colleagueId: 'alice',
    })).rejects.toBeInstanceOf(z.ZodError);
    const original = await chatCommand(nats.store, alice, create);
    expect(await chatCommand(nats.store, alice, create)).toEqual(original);
    await expect(chatCommand(nats.store, alice, { ...create, colleagueId: 'alice' }))
      .rejects.toThrow('Id reused');
    const send = { id: 'hello', conversationId: 'direct', text: 'Hello @agent' };
    const posted = await chatCommand(nats.store, bob, send);
    expect(await chatCommand(nats.store, bob, send)).toEqual(posted);
    const rows = await chatHistory(nats.store, 'test', 'direct');
    expect(rows[0]?.event.data).toEqual({
      conversationId: 'direct', createdBy: 'alice', mode: 'direct', participantIds: ['alice', 'bob'],
    });
    expect(rows.map(eventType)).toEqual(['conversation.created', 'message.posted']);
    expect(readConversationProse(rows[1]!.event.data)).toBe('Hello @agent');
    await expect(chatCommand(nats.store, alice, { ...create, colleagueId: 'carol' }))
      .rejects.toThrow('Id reused');
    await expect(chatCommand(nats.store, bob, { ...send, text: 'Changed' }))
      .rejects.toThrow('Id reused');
    await expect(chatCommand(nats.store, { silo: 'test', memberId: 'carol' }, {
      id: 'intrusion', conversationId: 'direct', text: 'Third person',
    })).rejects.toThrow();
    await expect(chatCommand(nats.store, bob, {
      id: 'stop', conversationId: 'direct', stopTurnId: 'hello',
    })).rejects.toThrow();
  } finally {
    await nats.close();
    await rm(directory, { recursive: true, force: true });
  }
});

function eventType(row: Awaited<ReturnType<typeof chatHistory>>[number]) {
  return row.event.type;
}

it.each(['direct', 'group'])(
  'refuses bridge reports and lifecycle admission for a %s conversation', async (mode) => {
  const nats = await natsFixture();
  const directory = await mkdtemp(`${tmpdir()}/direct-bridge-`);
  try {


    const person = { silo: 'test', memberId: 'alice' };
    const direct = { id: 'created', conversationId: 'direct', mode: 'direct', colleagueId: 'bob' };
    const group = { id: 'created', conversationId: 'direct', mode: 'group',
      participantIds: ['alice', 'bob'] };
    let creation: typeof direct | typeof group = direct;
    if (mode === 'group') creation = group;
    await chatCommand(nats.store, person, creation);
    await chatCommand(nats.store, person, {
      id: 'message', conversationId: 'direct', text: 'Hello @agent',
    });
    const computer = { silo: 'test', computerId: 'computer', assistantId: 'assistant' };
    const report = {
      sequence: 1, conversationId: 'direct', turnId: 'message',
      assistantId: 'assistant', type: 'agent.turn_started',
    };
    await expect(recordReport(nats.store, computer, report))
      .rejects.toThrow('Human conversation');
    await expect(turnCommand(nats.store, computer, {
      conversationId: 'direct', turnId: 'message', threadId: 'thread', status: 'started',
    })).rejects.toThrow('Human conversation');
    expect(await nats.store.head()).toBe(2);
  } finally {
    await nats.close();
    await rm(directory, { recursive: true, force: true });
  }
});
