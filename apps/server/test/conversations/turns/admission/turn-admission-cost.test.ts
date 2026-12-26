/** @file Measure how many events Server reads before admitting a turn on a long conversation. */
import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';
import { writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';

import { expect, it } from 'vitest';

import type { EventPayload } from '@opencrane/events-definitions/types';
import { computerCredentials } from '@opencrane/auth/credentials';
import { tokenIssuer } from '@opencrane/auth/tokens';
import { countReads, expectNoWholeReads, natsFixture } from '@opencrane/event-store/testing';
import { BudgetActor } from '@opencrane/models/budget-actor';
import { priceTableId } from '@opencrane/models-pricing';
import { envelope } from '@opencrane/event-store/model-event';
import { turnCommand } from '@opencrane/computers-lifecycle/turns';

import { recordReport } from '../../../../src/chat/reports/reports.ts';
import {
  AccessCase, AccessRole, AssistantKind, Execution, MessageField, SessionContext, SharedEvent,
  SigningFormat, WorkStatus,
} from '../../examples.ts';

const longConversation = 'long';
const Measurement = {
  Long: '500-event chat',
  New: 'new chat',
} as const;

async function admissionGrowth(longChat: boolean)
{
  const nats = await natsFixture();
  try {
    const store = nats.store;
    const directory = dirname(nats.env().NATS_CA_FILE);
    const keyOptions = { namedCurve: 'P-256',
      privateKeyEncoding: { type: SigningFormat.Private, format: 'pem' as const },
      publicKeyEncoding: { type: SigningFormat.Public, format: 'pem' as const } };
    const key = generateKeyPairSync('ec', keyOptions);
    const privateKeyPath = `${directory}/signing.pem`;
    await writeFile(privateKeyPath, key.privateKey, { mode: 0o600 });
    const tokens = await tokenIssuer({ privateKeyPath, issuer: 'https://test.invalid' });
    const computer = await tokens.computer({ silo: 'test', assistantId: 'assistant',
      computerId: 'computer', generation: 1 });
    const credentials = computerCredentials(store, tokens, 'test');

    const positions = new Map<string, number>();
    async function append(subject: string, type: string, data: EventPayload, id: string)
    {
      const event = envelope('test', subject, type, data, id);
      const command = { event, expectedSequence: positions.get(subject) ?? 0,
        historyChecked: true as const };
      const result = await store.append(command);
      assert.equal(result.status, 'appended');
      if (result.status !== WorkStatus.Appended)
        throw new Error('Fixture append refused');
      positions.set(subject, result.sequence);
    }
    await append('member-alice', SharedEvent.MemberJoined, {
      memberId: 'alice', role: AccessRole.Member, email: 'alice@example.test',
      displayName: 'Alice', invitationId: 'invite-alice',
    }, 'joined');
    const identity = { assistantId: 'assistant', computerId: 'computer', generation: 1 };
    await append('assistant-assistant', SharedEvent.AssistantCreated, {
      assistantId: 'assistant', ownerId: 'alice', kind: AssistantKind.Personal,
    }, 'assistant');
    await append('computer-assistant', SharedEvent.ComputerClaimed, {
      ...identity, tokenId: computer.id,
    }, 'claim');
    await append('computer-assistant', SharedEvent.ComputerReady, identity, 'ready');
    await append('budget-test', 'budget.ceiling_set', { scope: AccessCase.Global,
      dailyCeilingCents: 100_000_000, ceilingCents: 100_000_000, setBy: 'installation',
      defaultPayingGroupId: 'personal' }, 'budget');
    async function createChat(conversationId: string)
    {

      await append(`conversation-${conversationId}`, SharedEvent.ConversationCreated, {
        conversationId, assistantId: 'assistant', createdBy: 'alice', mode: SessionContext.Agent,
      }, `create-${conversationId}`);
    }
    async function post(conversationId: string, turnId: string)
    {
      const text = ({ utterance: 'Hello' });
      await append(`conversation-${conversationId}`, SharedEvent.MessagePosted, {
        conversationId, authorId: 'alice', authorKind: MessageField.Human, contentType: MessageField.Text, ...text,
      }, turnId);
    }
    if (longChat) {
      await createChat('long');
      await post('long', 'initial-message');
      for (let index = 0; index < 498; index++) {
        await append('conversation-long', SharedEvent.OutputLost, {
          conversationId: 'long', turnId: 'initial-message',
        }, `output-${index}`);
      }
    }
    let earlierTurns = 0;
    let reportSequence = 0;
    let previousLongReport = 0;
    const context = { silo: 'test', assistantId: 'assistant', computerId: 'computer' };
    const reads = countReads(store);
    const measuredReads: (typeof reads.calls)[] = [];
    const measurements: { turns: number; rows: number; milliseconds: number }[] = [];
    async function seedTurn()
    {
      const turnId = `seed-${earlierTurns}`;
      let conversationId = 'long';
      if (!longChat) {
        conversationId = `chat-${turnId}`;
        await createChat(conversationId);
        await post(conversationId, turnId);
      }
      const started = { assistantId: 'assistant', computerId: 'computer',
        conversationId, turnId, threadId: `thread-${conversationId}`,
        requesterId: 'alice', task: 'chat_turn', executionMode: Execution.MemoryFree };
      await append('computer-assistant', SharedEvent.ComputerStarted, started, `start-${turnId}`);
      await append('computer-assistant', SharedEvent.ComputerClosed, {
        ...started, status: WorkStatus.Completed,
      }, `close-${turnId}`);
      const timestamp = new Date().toISOString();
      const month = timestamp.slice(0, 7);
      await append('budget-test', 'budget.period_started', {
        periodStart: `${month}-01T00:00:00.000Z`,
      }, `period-${turnId}`);
      earlierTurns++;
    }
    async function oneAdmission(name: string, actor: BudgetActor, measured: boolean)
    {
      const conversationId = longChat ? longConversation : name;
      if (!longChat)
        await createChat(conversationId);
      const turnId = `message-${name}`;
      await post(conversationId, turnId);
      const start = { sequence: ++reportSequence, previousSequence: longChat ? previousLongReport : 0,
        conversationId, turnId, assistantId: 'assistant', type: SharedEvent.TurnStarted,
        threadId: `thread-${conversationId}`, requesterId: 'alice' };
      reads.clear();
      const began = performance.now();
      assert.equal(await recordReport(store, context, start), 'recorded');
      const admitted = await turnCommand(store, context, { ...start, status: WorkStatus.Started });
      const admittedCheck = expect(admitted);
      admittedCheck.toMatchObject({ payingGroupId: 'personal', executionMode: Execution.MemoryFree });
      const credentialReadStart = reads.calls.length;
      const grant = await credentials.turn({ ...start, task: 'chat_turn', model: 'gpt-6-luna' });
      const grantValueCheck = expect(grant.value);
      grantValueCheck.toBeTruthy();
      const credentialReads = reads.calls.slice(credentialReadStart);
      let credentialRows = 0;
      for (const read of credentialReads) credentialRows += read.rows;
      const credentialRowsCheck = expect(credentialRows);
      credentialRowsCheck.toBeLessThanOrEqual(2);
      const call = { model: 'gpt-6-luna', priceTableId, computerId: 'computer',
        assistantId: 'assistant', requesterId: 'alice', conversationId, turnId,
        threadId: start.threadId, payingGroupId: 'personal', contextDigest: '0'.repeat(64) };
      const reservationCheck = expect(await actor.beginCall(call));
      reservationCheck.toBeTruthy();
      if (measured) {
        const milliseconds = Math.round(performance.now() - began);
        let rows = 0;
        for (const read of reads.calls) rows += read.rows;
        measurements.push({ turns: earlierTurns, rows, milliseconds });
        measuredReads.push([...reads.calls]);
      }
      if (longChat)
        previousLongReport = start.sequence;
      await turnCommand(store, context, { ...start, status: WorkStatus.Completed });
      positions.set('computer-assistant', await store.head('computer-assistant'));
      positions.set('budget-test', await store.head('budget-test'));
      positions.set(`conversation-${conversationId}`, await store.head(`conversation-${conversationId}`));
      earlierTurns++;
    }
    for (const target of [10, 100, 500]) {
      while (earlierTurns < target - 1) await seedTurn();
      const actor = new BudgetActor(store, 'test');
      await actor.start();
      positions.set('budget-test', await store.head('budget-test'));
      await oneAdmission(`warm-${target}`, actor, false);
      await oneAdmission(`measured-${target}`, actor, true);
    }
    console.info(JSON.stringify({ shape: longChat ? Measurement.Long : Measurement.New, measurements }));
    const readsAfterFiveHundredTurns = expect(measurements[2]?.rows);
    readsAfterFiveHundredTurns.toBeLessThanOrEqual((measurements[0]?.rows ?? 0) + 2);
    for (const calls of measuredReads) expectNoWholeReads(calls);
  } finally {
    await nats.close();
  }
}
const chatLengths = it.each([false, true]);
chatLengths('keeps admission reads flat at 10, 100 and 500 turns, long chat=%s',
  admissionGrowth, 120_000);
