import { afterAll, beforeAll, expect, it } from 'vitest';
import { BudgetActor } from '@opencrane/models/budget-actor';
import { groupMembership } from '@opencrane/people/paying-group';
import { history } from '@opencrane/event-store/event-history';
import { chatHistory } from '@opencrane/conversations/commands';
import { turnCommand } from '@opencrane/computers-lifecycle/turns';
import type { ExecutionMode } from '@opencrane/conversations/admission/types';
import { saveInput, saveSession, savedSessionFixture } from '../../../support/conversations/saved-session.ts';

type SavedSessionCase = { mode: ExecutionMode; child: boolean };

let fixture: Awaited<ReturnType<typeof savedSessionFixture>>;
async function initialise() {
  fixture = await savedSessionFixture();
  await new BudgetActor(fixture.nats.store, 'test').start(2000, 20000, 'payer');
}
async function close() {
  await fixture?.close();
}
beforeAll(initialise, 120_000);
afterAll(close);

const cases = [
  { mode: 'restricted' as const, child: false },
  { mode: 'memory_free' as const, child: false },
  { mode: 'restricted' as const, child: true },
];

async function refusesSavedPayerWrite(testCase: SavedSessionCase) {
  const conversationId = `write-${testCase.mode}-${testCase.child}`;
  await saveSession(fixture, { conversationId, ...testCase, payer: 'other-payer' });
  for (const groupId of ['owners', 'payer', 'other-payer']) {
    await groupMembership(fixture.nats.store, 'test', 'alice', groupId, fixture.auth.binding);
  }
  expect((await fixture.auth.actsFor('alice', 'helper')).allowed).toBe(true);
  const before = await chatHistory(fixture.nats.store, 'test', conversationId);
  const payload = { id: `message-${conversationId}`, text: 'Must not be saved',
    ...(testCase.mode === 'memory_free' ? { executionMode: testCase.mode } : {}) };
  const response = await fixture.request(conversationId, 'messages', payload);
  expect(response.statusCode, response.body).toBe(403);
  expect(response.json()).toMatchObject({ status: 'refused' });
  expect(await chatHistory(fixture.nats.store, 'test', conversationId)).toEqual(before);
}
it.each(cases)('refuses a saved payer mismatch on write: $mode child=$child',
  refusesSavedPayerWrite);

async function refusesSavedPayerStart(testCase: SavedSessionCase) {
  const conversationId = `start-${testCase.mode}-${testCase.child}`;
  await saveSession(fixture, { conversationId, ...testCase, payer: 'other-payer' });
  const message = await saveInput(fixture, conversationId, testCase.mode);
  const context = { silo: 'test', assistantId: 'helper', computerId: 'computer',
    binding: fixture.auth.binding };
  const input = { conversationId, turnId: message.id, threadId: conversationId,
    status: 'started' as const, executionMode: testCase.mode };
  const before = await history(fixture.nats.store, 'computer-helper', 'test');
  await expect(turnCommand(fixture.nats.store, context, input))
    .rejects.toThrow('Paying group does not match the assistant');
  expect(await history(fixture.nats.store, 'computer-helper', 'test')).toEqual(before);
}
it.each(cases)('refuses a saved payer mismatch on start: $mode child=$child',
  refusesSavedPayerStart);
