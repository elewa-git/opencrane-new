
import { setTimeout as pause } from 'node:timers/promises';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { natsFixture } from '@opencrane/event-store/testing';
import { envelope } from '@opencrane/event-store/model-event';
import { fixture } from '../../../../../computer/test/bridge/bridge-gate-fixture.ts';

import { readChatFacts } from '@opencrane/conversations/chat-summary';
import { recordReport } from '../../../../src/chat/reports.ts';
import type { TurnCredentials } from '../../../../src/chat/credentials/turn-credentials.types.ts';
import { releaseTurnCredentials } from '../../../../src/chat/credentials/turn-credentials.ts';

let nats: Awaited<ReturnType<typeof natsFixture>>;
let computer: Awaited<ReturnType<typeof fixture>>;
const context = { silo: 'test', assistantId: 'assistant', computerId: 'computer' };
const turn = { conversationId: 'chat', turnId: 'turn', threadId: 'thread',
  requesterId: 'alice', task: 'chat_turn' as const, executionMode: 'restricted' as const };

async function setup()
{
  nats = await natsFixture();
  computer = await fixture(false);

  const member = envelope('test', 'member-alice', 'member.joined', { memberId: 'alice',
    email: 'alice@example.test', displayName: 'Alice', role: 'member' });
  const assistant = envelope('test', 'assistant-assistant', 'assistant.created', {
    assistantId: 'assistant', ownerId: 'alice', kind: 'personal' });
  const claimed = envelope('test', 'computer-assistant', 'computer.claimed', {
    assistantId: 'assistant', computerId: 'computer', generation: 1,
    sandboxUid: 'sandbox', tokenId: 'token:fixture' });
  const ready = envelope('test', 'computer-assistant', 'computer.ready', {
    assistantId: 'assistant', computerId: 'computer', generation: 1 });
  const created = envelope('test', 'conversation-chat', 'conversation.created', {
    conversationId: 'chat', createdBy: 'alice', assistantId: 'assistant', mode: 'agent_session' });
  const message = envelope('test', 'conversation-chat', 'message.posted', {
    conversationId: 'chat', authorId: 'alice', authorKind: 'human', contentType: 'text',
    ...({ utterance: 'New question' }) }, 'turn');
  const admitted = envelope('test', 'computer-assistant', 'computer.turn_started', {
    ...turn, assistantId: 'assistant', computerId: 'computer' });
  await nats.seed([member, assistant, claimed, ready, created, message, admitted]);
}

async function cleanup()
{
  vi.restoreAllMocks();
  await computer?.close();
  await nats?.close();
}
beforeEach(setup);
afterEach(cleanup);

async function refusesRetryWithoutInitialDependencies(retrySequence: number)
{
  const options = { silo: 'test', store: nats.store };
  const signed = vi.spyOn(computer.issuer, 'turn');
  const delivered = vi.fn();
  for (const sequence of [1, retrySequence]) {
    const report = { conversationId: turn.conversationId, turnId: turn.turnId,
      threadId: turn.threadId, assistantId: 'assistant', type: 'agent.turn_started',
      executionMode: turn.executionMode, sequence, previousSequence: sequence - 1 };
    const result = await recordReport(nats.store, context, report);
    const delivery = { ...report, replay: result === 'duplicate' };
    const acknowledgement: TurnCredentials = {};
    const credentialDelivery = {
      report: delivery, binding: turn,
      acknowledgement, deliverInitial: delivered,
    };
    await releaseTurnCredentials(options, context, computer.issuer, credentialDelivery);
    const outcome = expect(acknowledgement);
    outcome.toEqual({ refused: 'memory_context_unavailable' });
    const facts = await readChatFacts(nats.store, 'test', 'chat', 'turn');
    const savedMemory = expect(facts.memoryContext);
    savedMemory.toBeUndefined();
  }
  const signing = expect(signed);
  signing.not.toHaveBeenCalled();
  const initialDelivery = expect(delivered);
  initialDelivery.not.toHaveBeenCalled();
}
it.each([1, 2])('refuses report %i after initial delivery lacked its dependencies',
  refusesRetryWithoutInitialDependencies);

async function selectsProfilesBeforeStartingTheShortAccessCheck()
{
  const memoryFreeTurn = { ...turn, executionMode: 'memory_free' as const };
  const report = { conversationId: turn.conversationId, turnId: turn.turnId,
    threadId: turn.threadId };
  function loadOAuthConfiguration()
  {
    return Promise.resolve(undefined);
  }
  async function slowRows()
  {
    await pause(2_200);
    return [];
  }
  const binding = { apiUrl: 'http://127.0.0.1:0', storeId: 'test',
    authorizationModelId: 'test', silo: 'test' };
  const options = { silo: 'test', store: nats.store, binding,
    catalogue: { rows: slowRows },
    loadOAuthConfiguration };
  const acknowledgement: TurnCredentials = {};
  const delivered = vi.fn();
  const credentialDelivery = {
    report, binding: memoryFreeTurn,
    acknowledgement, deliverInitial: delivered,
  };
  await releaseTurnCredentials(options, context, computer.issuer, credentialDelivery);
  const refusal = expect(acknowledgement.refused);
  refusal.toBeUndefined();
  const pass = expect(acknowledgement.token);
  pass.toBeTruthy();
}
it('finishes slow account selection before the two-second turn access check',
  selectsProfilesBeforeStartingTheShortAccessCheck, 30_000);
