import { afterAll, beforeAll, expect, it } from 'vitest';
import { BudgetActor } from '@opencrane/models/budget-actor';
import { groupMembership } from '@opencrane/people/paying-group';
import { history } from '@opencrane/event-store/event-history';
import { chatHistory } from '@opencrane/conversations/commands';
import { turnCommand } from '@opencrane/computers-lifecycle/turns';
import type { ExecutionMode } from '@opencrane/conversations/admission/types';
import { saveInput, saveSession, savedSessionFixture } from '../../../support/conversations/saved-session.ts';

type SavedSessionCase = { mode: ExecutionMode; child: boolean };

/** Check the saved payer under both session modes with independent wire values. */
const executionExamples = { Restricted: 'restricted', MemoryFree: 'memory_free' } as const;
const stateExamples = { Refused: 'refused', Started: 'started' } as const;
const dailyCeilingCents = 2_000;
const ceilingCents = 20_000;
let fixture: Awaited<ReturnType<typeof savedSessionFixture>>;
async function initialise()
{
  fixture = await savedSessionFixture();
  const actor = new BudgetActor(fixture.nats.store, 'test');
  await actor.start(dailyCeilingCents, ceilingCents, 'payer');
}
async function close()
{
  await fixture?.close();
}
beforeAll(initialise, 120_000);
afterAll(close);

const cases = [
  { mode: executionExamples.Restricted, child: false },
  { mode: executionExamples.MemoryFree, child: false },
  { mode: executionExamples.Restricted, child: true },
];

async function refusesSavedPayerWrite(testCase: SavedSessionCase)
{
  const conversationId = `write-${testCase.mode}-${testCase.child}`;
  await saveSession(fixture, { conversationId, ...testCase, payer: 'other-payer' });
  for (const groupId of ['owners', 'payer', 'other-payer']) {
    await groupMembership(fixture.nats.store, 'test', 'alice', groupId,
      { binding: fixture.auth.binding });
  }
  const actsFor = expect((await fixture.auth.actsFor('alice', 'helper')).allowed);
  actsFor.toBe(true);
  const before = await chatHistory(fixture.nats.store, 'test', conversationId);
  const payload = { id: `message-${conversationId}`, text: 'Must not be saved',
    ...(testCase.mode === executionExamples.MemoryFree ? { executionMode: testCase.mode } : {}) };
  const response = await fixture.request(conversationId, 'messages', payload);
  const refusalCode = expect(response.statusCode, response.body);
  refusalCode.toBe(403);
  const responseBody = expect(response.json());
  responseBody.toMatchObject({ status: stateExamples.Refused });
  const sameHistory = expect(await chatHistory(fixture.nats.store, 'test', conversationId));
  sameHistory.toEqual(before);
}
it.each(cases)('refuses a saved payer mismatch on write: $mode child=$child',
  refusesSavedPayerWrite);

async function refusesSavedPayerStart(testCase: SavedSessionCase)
{
  const conversationId = `start-${testCase.mode}-${testCase.child}`;
  await saveSession(fixture, { conversationId, ...testCase, payer: 'other-payer' });
  const message = await saveInput(fixture, conversationId, testCase.mode);
  const context = { silo: 'test', assistantId: 'helper', computerId: 'computer',
    binding: fixture.auth.binding };
  const input = { conversationId, turnId: message.id, threadId: conversationId,
    status: stateExamples.Started, executionMode: testCase.mode };
  const before = await history(fixture.nats.store, 'computer-helper', 'test');
  const wrongPayer = expect(turnCommand(fixture.nats.store, context, input)).rejects;
  await wrongPayer.toThrow('Paying group does not match the assistant');
  const unchangedTurns = expect(await history(fixture.nats.store, 'computer-helper', 'test'));
  unchangedTurns.toEqual(before);
}
it.each(cases)('refuses a saved payer mismatch on start: $mode child=$child',
  refusesSavedPayerStart);
