/** @file Check that retries and slow account selection cannot bypass the turn credential checks. */

import assert from 'node:assert/strict';
import { setTimeout as pause } from 'node:timers/promises';
import { afterEach, beforeEach, it, vi } from 'vitest';

import { readChatFacts } from '@opencrane/conversations-history-summary';
import { envelope } from '@opencrane/event-store/model-event';
import { natsFixture } from '@opencrane/event-store/testing';

import { fixture } from '../../../../../computer/test/bridge/bridge-gate-fixture.ts';
import { releaseTurnCredentials } from '../../../../src/chat/credentials/turn-credentials.ts';
import type { TurnCredentials, TurnCredentialDelivery }
  from '../../../../src/chat/credentials/turn-credentials.types.ts';
import { recordReport } from '../../../../src/chat/reports/reports.ts';
import { AccessRole, ActorId, AssistantKind, Execution, MessageField, SessionContext, SharedEvent }
  from '../../examples.ts';

type Catalogue = NonNullable<Parameters<typeof releaseTurnCredentials>[0]['catalogue']>;
const chatTask = 'chat_turn' as const;
const duplicate = 'duplicate';
const noMemory = 'memory_context_unavailable';
const selectionDelayMs = 2200;

let nats: Awaited<ReturnType<typeof natsFixture>>;
let computer: Awaited<ReturnType<typeof fixture>>;
const context = { silo: 'test', assistantId: 'assistant', computerId: 'computer' };
const turn = { conversationId: 'chat', turnId: 'turn', threadId: 'thread',
  requesterId: ActorId.Alice, task: chatTask, executionMode: Execution.Restricted };

/** Seed the exact conversation and Computer state required to admit the turn. */
async function setup()
{
  nats = await natsFixture();
  computer = await fixture(false);

  const member = envelope('test', 'member-alice', SharedEvent.MemberJoined, { memberId: ActorId.Alice,
    email: 'alice@example.test', displayName: 'Alice', role: AccessRole.Member });
  const assistant = envelope('test', 'assistant-assistant', SharedEvent.AssistantCreated, {
    assistantId: 'assistant', ownerId: ActorId.Alice, kind: AssistantKind.Personal });
  const claimed = envelope('test', 'computer-assistant', SharedEvent.ComputerClaimed, {
    assistantId: 'assistant', computerId: 'computer', generation: 1,
    sandboxUid: 'sandbox', tokenId: 'token:fixture' });
  const ready = envelope('test', 'computer-assistant', SharedEvent.ComputerReady, {
    assistantId: 'assistant', computerId: 'computer', generation: 1 });
  const created = envelope('test', 'conversation-chat', SharedEvent.ConversationCreated, {
    conversationId: 'chat', createdBy: ActorId.Alice, assistantId: 'assistant', mode: SessionContext.Agent });
  const message = envelope('test', 'conversation-chat', SharedEvent.MessagePosted, {
    conversationId: 'chat', authorId: ActorId.Alice, authorKind: MessageField.Human, contentType: MessageField.Text,
    ...({ utterance: 'New question' }) }, 'turn');
  const admitted = envelope('test', 'computer-assistant', SharedEvent.ComputerStarted, {
    ...turn, assistantId: 'assistant', computerId: 'computer' });
  await nats.seed([member, assistant, claimed, ready, created, message, admitted]);
}

/** Release the test Computer and event store after each scenario. */
async function cleanup()
{
  vi.restoreAllMocks();
  await computer?.close();
  await nats?.close();
}
beforeEach(setup);
afterEach(cleanup);

/** Reject a repeated start when the original private input could not be delivered. */
async function refusesRetryWithoutInitialDependencies(retrySequence: number)
{
  const options = { silo: 'test', store: nats.store };
  const signed = vi.spyOn(computer.issuer, 'turn');
  const delivered = vi.fn<TurnCredentialDelivery['deliverInitial']>();
  for (const sequence of [1, retrySequence]) {
    const report = { conversationId: turn.conversationId, turnId: turn.turnId,
      threadId: turn.threadId, assistantId: 'assistant', type: SharedEvent.TurnStarted,
      executionMode: turn.executionMode, sequence, previousSequence: sequence - 1 };
    const result = await recordReport(nats.store, context, report);
    const delivery = { ...report, replay: result === duplicate };
    const acknowledgement: TurnCredentials = {};
    const credentialDelivery = {
      report: delivery, binding: turn,
      acknowledgement, deliverInitial: delivered,
    };
    await releaseTurnCredentials(options, context, computer.issuer, credentialDelivery);
    assert.deepEqual(acknowledgement, { refused: noMemory });
    const facts = await readChatFacts(nats.store, 'test', 'chat', 'turn');
    assert.equal(facts.memoryContext, undefined);
  }
  assert.equal(signed.mock.calls.length, 0);
  assert.equal(delivered.mock.calls.length, 0);
}
it.each([1, 2])('refuses report %i after initial delivery lacked its dependencies',
  refusesRetryWithoutInitialDependencies);

/** Verify account selection finishes before the short access check starts. */
async function selectsProfilesBeforeStartingTheShortAccessCheck()
{
  const memoryFreeTurn = { ...turn, executionMode: Execution.MemoryFree };
  const report = { conversationId: turn.conversationId, turnId: turn.turnId,
    threadId: turn.threadId };
  /** Keep the test independent of any configured sign-in provider. */
  function loadOAuthConfiguration()
  {
    return Promise.resolve(undefined);
  }
  const binding = { apiUrl: 'http://127.0.0.1:0', storeId: 'test',
    authorizationModelId: 'test', silo: 'test' };
  /** Hold the catalogue read beyond the two-second window and return no profiles. */
  async function rows(): ReturnType<Catalogue['rows']>
  {
    await pause(selectionDelayMs);
    return [];
  }
  const options = { silo: 'test', store: nats.store, binding, catalogue: { rows },
    loadOAuthConfiguration };
  const acknowledgement: TurnCredentials = {};
  const delivered = vi.fn<TurnCredentialDelivery['deliverInitial']>();
  const credentialDelivery = {
    report, binding: memoryFreeTurn,
    acknowledgement, deliverInitial: delivered,
  };
  await releaseTurnCredentials(options, context, computer.issuer, credentialDelivery);
  assert.equal(acknowledgement.refused, undefined);
  assert.ok(acknowledgement.token);
}
it('finishes slow account selection before the two-second turn access check',
  selectsProfilesBeforeStartingTheShortAccessCheck, 30_000);
