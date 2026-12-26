import { afterEach, expect, it } from 'vitest';
import { natsFixture } from '@opencrane/event-store/testing';
import { BudgetActor } from '@opencrane/models/budget-actor';
import { envelope } from '@opencrane/event-store/model-event';
import { turnCommand } from '@opencrane/computers-lifecycle/turns';

let nats: Awaited<ReturnType<typeof natsFixture>>;
async function close() {
  await nats?.close();
}
afterEach(close);

const context = { silo: 'test', assistantId: 'assistant', computerId: 'computer' };
const input = { conversationId: 'conversation', turnId: 'message', threadId: 'thread',
  status: 'started' as const };
async function seedTurn() {
  nats = await natsFixture();
  const actor = new BudgetActor(nats.store, 'test');
  await actor.start(2000, 20000, 'personal-default');
  const rows = [
    envelope('test', 'member-alice', 'member.joined', { memberId: 'alice',
      email: 'alice@example.test', displayName: 'Alice', role: 'owner' }),
    envelope('test', 'assistant-assistant', 'assistant.created', {
      assistantId: 'assistant', ownerId: 'alice', kind: 'personal' }),
    envelope('test', 'computer-assistant', 'computer.ready', { assistantId: 'assistant',
      computerId: 'computer', generation: 1, podUid: 'pod' }),
    envelope('test', 'conversation-conversation', 'conversation.created', {
      conversationId: 'conversation', assistantId: 'assistant', createdBy: 'alice',
      mode: 'agent_session' }),
    envelope('test', 'conversation-conversation', 'message.posted', {
      conversationId: 'conversation', authorId: 'alice', authorKind: 'human',
      utterance: 'Saved conversation prose', contentType: 'text' }, 'message'),
  ];
  await nats.seed(rows);
  expect(await turnCommand(nats.store, context, input)).toMatchObject({
    payingGroupId: 'personal-default' });
  return actor;
}

const scopes = ['personal-default', 'other', 'recovered'] as const;
async function checksRenewal(scope: typeof scopes[number]) {
  const actor = await seedTurn();
  const scopeId = scope === 'other' ? 'other' : 'personal-default';
  const limit = { scope: 'paying_group', scopeId, ceilingCents: 0, setBy: 'alice' };
  await actor.configure(limit);
  if (scope === 'recovered') {
    await actor.configure({ ...limit, ceilingCents: 20000 });
  }
  const renewal = turnCommand(nats.store, context, input);
  if (scope === 'other') {
    await expect(renewal).resolves.toMatchObject({ payingGroupId: 'personal-default' });
  } else {
    await expect(renewal).rejects.toThrow('spending');
  }
  expect(actor.state.reservations).toEqual([]);
  expect(actor.state.dispatches).toEqual([]);
}
it.each(scopes)('checks the saved turn before renewing after a %s stop', checksRenewal);

const accessRefusals = [
  { state: 'removed member', message: 'Active silo membership required' },
  { state: 'other requester', message: 'Thread belongs to another requester or conversation' },
  { state: 'closed turn', message: 'Turn is closed' },
] as const;

async function refusesAccessBeforeSpending(test: typeof accessRefusals[number]) {
  const actor = await seedTurn();
  const limit = { scope: 'paying_group', scopeId: 'personal-default',
    ceilingCents: 0, setBy: 'alice' };
  await actor.configure(limit);
  if (test.state === 'removed member') {
    const removed = envelope('test', 'member-alice', 'member.removed', {
      memberId: 'alice', removedBy: 'admin' });
    await nats.seed([removed]);
  } else if (test.state === 'other requester') {
    const otherTurn = envelope('test', 'computer-assistant', 'computer.turn_started', {
      assistantId: 'assistant', computerId: 'computer', conversationId: 'conversation',
      turnId: 'other', threadId: 'thread', requesterId: 'bob', task: 'chat_turn' });
    await nats.seed([otherTurn]);
  } else {
    const closeInput = { ...input, status: 'completed' as const };
    await turnCommand(nats.store, context, closeInput);
  }
  await expect(turnCommand(nats.store, context, input)).rejects.toThrow(test.message);
  expect(actor.state.reservations).toEqual([]);
  expect(actor.state.dispatches).toEqual([]);
}
it.each(accessRefusals)('refuses a $state before revealing a spending stop',
  refusesAccessBeforeSpending);

async function refusesQueuedStartAfterRecovery() {
  const actor = await seedTurn();
  const queued = envelope('test', 'conversation-conversation', 'message.posted', {
    conversationId: 'conversation', authorId: 'alice', authorKind: 'human',
    utterance: 'Saved conversation prose', contentType: 'text' }, 'queued');
  await nats.seed([queued]);
  const limit = { scope: 'paying_group', scopeId: 'personal-default', setBy: 'alice' };
  await actor.configure({ ...limit, ceilingCents: 0 });
  await actor.configure({ ...limit, ceilingCents: 20000 });
  const queuedStart = { ...input, turnId: 'queued', threadId: 'queued-thread' };
  await expect(turnCommand(nats.store, context, queuedStart)).rejects.toThrow('spending');
}
it('refuses a queued start after recovery before the stop handler has run',
  refusesQueuedStartAfterRecovery);

async function refusesNewMessageDuringStop() {
  const actor = await seedTurn();
  await actor.configure({ scope: 'paying_group', scopeId: 'personal-default',
    ceilingCents: 0, setBy: 'alice' });
  const queued = envelope('test', 'conversation-conversation', 'message.posted', {
    conversationId: 'conversation', authorId: 'alice', authorKind: 'human',
    utterance: 'Saved conversation prose', contentType: 'text' }, 'new');
  await nats.seed([queued]);
  const newStart = { ...input, turnId: 'new', threadId: 'new-thread' };
  await expect(turnCommand(nats.store, context, newStart)).rejects.toThrow('spending');
}
it('refuses a new message while the spending stop is already active', refusesNewMessageDuringStop);
