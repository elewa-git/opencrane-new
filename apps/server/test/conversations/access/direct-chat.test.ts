/** @file Check who can participate when colleagues chat without an assistant. */
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';

import { assert, expect, it } from 'vitest';
import { z } from 'zod';

import { turnCommand } from '@opencrane/computers-lifecycle/turns';
import { chatCommand, chatHistory } from '@opencrane/conversations/commands';
import { natsFixture } from '@opencrane/event-store/testing';
import { ConversationMode } from '@opencrane/events-conversations/modes';
import { conversationUtteranceSchema } from '@opencrane/events-conversations-prose';
import { ComputerReportType } from '@opencrane/events-conversations-reports';
import { TurnStatus } from '@opencrane/events-conversations-turns/fields';

import { recordReport } from '../../../src/chat/reports/reports.ts';

async function retryDirectChat()
{
  const nats = await natsFixture();
  const directory = await mkdtemp(`${tmpdir()}/direct-chat-`);
  try {


    const alice = { silo: 'test', memberId: 'alice' };
    const bob = { silo: 'test', memberId: 'bob' };
    const create = {
      id: 'create', conversationId: 'direct', mode: ConversationMode.Colleague, colleagueId: 'bob',
    };
    const invalidParticipantCheck = expect(chatCommand(nats.store, alice, {
      ...create, id: 'self', colleagueId: 'alice',
    }));
    await invalidParticipantCheck.rejects.toBeInstanceOf(z.ZodError);
    const original = await chatCommand(nats.store, alice, create);
    const retriedCreationCheck = expect(await chatCommand(nats.store, alice, create));
    retriedCreationCheck.toEqual(original);
    const changedParticipantCheck = expect(chatCommand(nats.store, alice, { ...create, colleagueId: 'alice' }));
    await changedParticipantCheck.rejects.toThrow('Id reused');
    const send = { id: 'hello', conversationId: 'direct', text: 'Hello @agent' };
    const posted = await chatCommand(nats.store, bob, send);
    const retriedSendCheck = expect(await chatCommand(nats.store, bob, send));
    retriedSendCheck.toEqual(posted);
    const rows = await chatHistory(nats.store, 'test', 'direct');
    // Pin the saved spelling independently of the command's mode.
    assert.strictEqual(ConversationMode.Colleague, 'direct');
    const participantsCheck = expect(rows[0]?.event.data);
    participantsCheck.toEqual({
      conversationId: 'direct', createdBy: 'alice', mode: ConversationMode.Colleague,
      participantIds: ['alice', 'bob'],
    });
    const postedMessagesCheck = expect(rows.map(eventType));
    postedMessagesCheck.toEqual(['conversation.created', 'message.posted']);
    assert.strictEqual(conversationUtteranceSchema.parse(rows[1]!.event.data), 'Hello @agent');
    const differentRecipientCheck = expect(chatCommand(nats.store, alice, { ...create, colleagueId: 'carol' }));
    await differentRecipientCheck.rejects.toThrow('Id reused');
    const differentTextCheck = expect(chatCommand(nats.store, bob, { ...send, text: 'Changed' }));
    await differentTextCheck.rejects.toThrow('Id reused');
    const outsiderSendCheck = expect(chatCommand(nats.store, { silo: 'test', memberId: 'carol' }, {
      id: 'intrusion', conversationId: 'direct', text: 'Third person',
    }));
    await outsiderSendCheck.rejects.toThrow();
    const assistantTurnCheck = expect(chatCommand(nats.store, bob, {
      id: 'stop', conversationId: 'direct', stopTurnId: 'hello',
    }));
    await assistantTurnCheck.rejects.toThrow();
  } finally {
    await nats.close();
    await rm(directory, { recursive: true, force: true });
  }
}

it('records two direct participants, retries without duplicates and never admits an assistant turn',
  retryDirectChat);

function eventType(row: Awaited<ReturnType<typeof chatHistory>>[number])
{
  return row.event.type;
}

const humanModes = [ConversationMode.Colleague, ConversationMode.Group];

async function refuseAssistantTurn(mode: (typeof humanModes)[number])
{
  const nats = await natsFixture();
  const directory = await mkdtemp(`${tmpdir()}/direct-bridge-`);
  try {
    const person = { silo: 'test', memberId: 'alice' };
    const direct = { id: 'created', conversationId: 'direct', mode: ConversationMode.Colleague, colleagueId: 'bob' };
    const group = { id: 'created', conversationId: 'direct', mode: ConversationMode.Group,
      participantIds: ['alice', 'bob'] };
    let creation: typeof direct | typeof group = direct;
    if (mode === ConversationMode.Group)
      creation = group;
    await chatCommand(nats.store, person, creation);
    await chatCommand(nats.store, person, {
      id: 'message', conversationId: 'direct', text: 'Hello @agent',
    });
    const computer = { silo: 'test', computerId: 'computer', assistantId: 'assistant' };
    const report = {
      sequence: 1, conversationId: 'direct', turnId: 'message',
      assistantId: 'assistant', type: ComputerReportType.TurnStarted,
    };
    const humanConversation = 'Human conversation';
    const reportCheck = expect(recordReport(nats.store, computer, report));
    await reportCheck.rejects.toThrow(humanConversation);
    const turn = {
      conversationId: 'direct', turnId: 'message', threadId: 'thread', status: TurnStatus.Started,
    };
    const turnCheck = expect(turnCommand(nats.store, computer, turn));
    await turnCheck.rejects.toThrow(humanConversation);
    const position = expect(await nats.store.head());
    position.toBe(2);
  } finally {
    await nats.close();
    await rm(directory, { recursive: true, force: true });
  }
}

it.each(humanModes)(
  'refuses bridge reports and lifecycle admission for a %s conversation', refuseAssistantTurn);
