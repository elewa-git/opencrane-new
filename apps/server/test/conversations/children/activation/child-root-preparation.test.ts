import { afterAll, afterEach, beforeAll, expect, it, vi } from 'vitest';
import { grantStream } from '@opencrane/authz/members';
import { failingPublishStore } from '@opencrane/nats-broker-fixture';
import { budgetRootAllowanceSetDataSchema } from '@opencrane/events-budgets/roots';
import {
  childRequestedDataSchema,
  childStartFailedEventSchema,
} from '@opencrane/events-conversations-children/request';
import { BudgetActor } from '@opencrane/budgets-actor';
import { history } from '@opencrane/event-store/event-history';
import { allocateChildRoot } from '@opencrane/conversations-children-requests/root';
import type {
  ChildBudget,
  ChildRequestInput,
} from '@opencrane/conversations-children-requests/types';
import { activateRequestedChild } from '@opencrane/conversations-children-requests/activation';
import { addChildFirstInput } from '@opencrane/conversations-children-requests/first-input';
import { createRequestedChild, requestChild } from '@opencrane/conversations-children-requests';
import { retryChildRequest } from '@opencrane/conversations-children-requests/retry';
import { summonFixture } from '../../../support/conversations/sessions/child-summon.ts';

let context: Awaited<ReturnType<typeof summonFixture>>;
let actor: BudgetActor;
const expensive = 'gpt-6.1-sol';
const cheap = 'gpt-6-luna';
const selected = { threadId: 'prepared-thread', computerId: 'computer', generation: 1, model: expensive };
const provider = { providerId: 'primary', revision: 1, changedBy: 'alice',
  expectedProviderSequence: 0 };
async function setup() {
  context = await summonFixture();
  for (const model of [expensive, cheap]) {
    for (const [granteeKind, granteeId] of [['member', 'alice'], ['assistant', 'helper']]) {
      await context.append(grantStream('model', model), 'grant.given',
        { resourceType: 'model', resourceId: model, granteeKind, granteeId, grantedBy: 'alice' });
    }
  }
  actor = new BudgetActor(context.nats.store, 'test');
  await actor.start(10_000, 10_000, 'payer');
  await context.append('provider-primary', 'provider.created',
    { providerId: 'primary', revision: 1, changedBy: 'alice', provider: 'openai', name: 'Primary' }, false);
}
async function close() {
  await context?.close();
}
beforeAll(setup, 60_000);
afterAll(close);
afterEach(vi.restoreAllMocks);
async function choose(model = expensive, state = 'active', kind = 'assistant') {
  await context.append('provider-primary', 'provider.model_binding_set',
    { ...provider, model, state, kind, dependantId: kind === 'assistant' ? 'helper' : 'test',
      task: 'chat_turn', previousBindingSequence: 0 }, false);
}
async function ready(computerId = 'computer', generation = 1) {
  await context.append('computer-helper', 'computer.ready',
    { assistantId: 'helper', computerId, generation }, false);
}
async function prepare(allowanceBoundCents = 1000) {
  await ready();
  actor = new BudgetActor(context.nats.store, 'test');
  await actor.start();
  const input = { ...await context.parent(), payingGroupId: 'payer', allowanceBoundCents };
  selected.threadId = `prepared-${input.requestId}`;
  const intent = await requestChild(context.options, 'alice', input);
  const data = childRequestedDataSchema.parse(intent.event.data);
  const creation = await createRequestedChild(context.options, 'alice', input);
  await context.auth.handler.handle(creation.event, context.db);
  await addChildFirstInput(context.options, 'alice', input);
  const before = await context.nats.store.head();
  await activateRequestedChild(context.options, 'alice', input, 1);
  expect(await context.nats.store.head()).toBe(before + 1);
  return { input, intent, data };
}
async function rejects(input: ChildRequestInput, selection = selected) {
  const before = await context.nats.store.head();
  await expect(allocateChildRoot(context.options, actor, 'alice', input, 1, selection))
    .rejects.toThrow();
  expect(await context.nats.store.head()).toBe(before);
}
async function drainingChoice() {
  const saved = await prepare();
  await context.append('provider-primary', 'provider.managed_calls_drain_set',
    { ...provider, draining: true, expectedDrainSequence: 0 }, false);
  await rejects(saved.input);
}
it('refuses draining legacy mode without allocating', drainingChoice);
async function missingChoice() {
  const saved = await prepare();
  await context.append('budget-test', 'provider.managed_calls_enabled', provider, false);
  await rejects(saved.input);
}
it('refuses missing enabled choices without allocating', missingChoice);

async function savedModel(model: string) {
  await choose(cheap, 'active', 'silo_default');
  await choose(model);
  const alternative = { ...selected, model: cheap };
  const saved = await prepare(1);
  const before = await context.nats.store.head();
  const root = await allocateChildRoot(context.options, actor, 'alice', saved.input, 1, alternative);
  expect(root.allowanceCents).toBe(1);
  expect(await context.nats.store.head()).toBe(before + 1);
  expect(actor.state.reservations).toEqual([]);
  expect(actor.state.dispatches).toEqual([]);
}
it.each([expensive, cheap])('keeps the child allowance when the saved model is %s', savedModel);

async function invalidPreparation(kind: string) {
  await choose();
  const saved = await prepare();
  let selection = selected;
  if (kind === 'computer') {
    selection = { ...selected, computerId: 'other' };
  }
  if (kind === 'generation') {
    selection = { ...selected, generation: 2 };
  }
  if (kind === 'paused') {
    await choose(expensive, 'paused');
  }
  if (kind === 'suspended') {
    await context.append('computer-helper', 'computer.suspended',
      { assistantId: 'helper', computerId: 'computer' }, false);
  }
  if (kind === 'used thread' || kind === 'foreign thread owner') {
    const turnId = kind === 'used thread' ? 'another-turn' : saved.data.firstInputId;
    const requesterId = kind === 'foreign thread owner' ? 'bob' : 'alice';
    await context.append('computer-helper', 'computer.turn_started',
      { assistantId: 'helper', computerId: 'computer',
        conversationId: saved.data.childConversationId, turnId,
        threadId: selected.threadId, requesterId,
        task: 'chat_turn', executionMode: 'restricted' }, false);
  }
  await rejects(saved.input, selection);
}
it.each(['computer', 'generation', 'paused', 'suspended', 'used thread', 'foreign thread owner'])(
  'refuses a prepared selection with invalid %s', invalidPreparation);

async function usesSavedComputerId() {
  await choose();
  const saved = await prepare();
  const computerId = 'computer.fixture';
  await ready(computerId);
  const selection = { ...selected, computerId };
  const root = await allocateChildRoot(context.options, actor, 'alice', saved.input, 1, selection);
  expect(root.computerId).toBe(computerId);
}
it('accepts an exact saved computer id outside the chat id format', usesSavedComputerId);

async function changesWhileQueued(kind: string) {
  await choose();
  const saved = await prepare();
  const entered = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  const original: ChildBudget['setRootAllowance'] = actor.setRootAllowance.bind(actor);
  async function pause(...args: Parameters<typeof original>) {
    entered.resolve();
    await release.promise;
    return original(...args);
  }
  vi.spyOn<ChildBudget, 'setRootAllowance'>(actor, 'setRootAllowance').mockImplementationOnce(pause);
  const pending = allocateChildRoot(context.options, actor, 'alice', saved.input, 1, selected);
  const refused = expect(pending).rejects.toThrow();
  await Promise.race([entered.promise, pending]);
  try {
    if (kind === 'model') {
      await choose(cheap);
    }
    if (kind === 'same model revision') {
      await choose();
    }
    if (kind === 'paused') {
      await choose(expensive, 'paused');
    }
    if (kind === 'computer') {
      await ready('replacement', 2);
    }
    const before = await context.nats.store.head();
    release.resolve();
    await refused;
    expect(await context.nats.store.head()).toBe(before);
  } finally {
    release.resolve();
  }
}
it.each(['model', 'same model revision', 'paused', 'computer'])(
  'refuses a changed %s after preparation resumes', changesWhileQueued);

async function failedPublishChange(kind: string) {
  await choose();
  const saved = await prepare();
  const connection = await context.nats.client('command');
  const retry = await failingPublishStore(connection);
  const options = { ...context.options, store: retry.store };
  const restarted = new BudgetActor(retry.store, 'test');
  await restarted.start();
  const before = await context.nats.store.head('budget-test');
  async function change() {
    if (kind === 'model') {
      await choose(cheap);
    }
    if (kind === 'computer') {
      await ready('replacement', 2);
    }
    if (kind === 'deadline') {
      vi.spyOn(performance, 'now').mockReturnValue(performance.now() + 2001);
    }
    if (kind === 'removal') {
      await context.append(`participation-${saved.input.conversationId}`, 'participant.removed',
        { conversationId: saved.input.conversationId, participantId: 'alice', removedBy: 'bob' });
    }
    if (kind === 'closure') {
      await context.append(`conversation-${saved.input.conversationId}`, 'conversation.closed',
        { conversationId: saved.input.conversationId, closedBy: 'alice' }, false);
    }
    if (kind === 'new attempt') {
      // Keep detecting conflicting old history that today's failure command cannot create.
      const id = `${saved.intent.event.id}-failure`;
      const event = childStartFailedEventSchema.parse({ id, commandId: id, silo: 'test',
        subject: `conversation-${saved.input.conversationId}`, type: 'conversation.child_start_failed',
        source: 'opencrane-server', time: new Date().toISOString(),
        principal: { kind: 'system', id: 'opencrane-server' },
        data: { conversationId: saved.input.conversationId, requestId: saved.input.requestId,
          childConversationId: saved.data.childConversationId, intentEventId: saved.intent.event.id,
          attempt: 1, stage: 'activation', reason: 'access_refused' } });
      await context.nats.seed([event]);
      const request = { retryId: 'retry', failureEventId: id };
      await retryChildRequest(context.options, 'alice', saved.input.conversationId,
        saved.input.requestId, request);
    }
  }
  retry.failNextPublish(change);
  if (kind === 'unchanged') {
    const root = await allocateChildRoot(options, restarted, 'alice', saved.input, 1, selected);
    expect(root.allowanceCents).toBe(1000);
    expect(retry.publishAttempts()).toBe(2);
  } else {
    await expect(allocateChildRoot(options, restarted, 'alice', saved.input, 1, selected))
      .rejects.toThrow();
    expect(await context.nats.store.head('budget-test')).toBe(before);
    expect(retry.publishAttempts()).toBe(1);
  }
}
it.each(['model', 'computer', 'deadline', 'removal', 'closure', 'new attempt', 'unchanged'])(
  'checks preparation and access on real transport retry: %s', failedPublishChange);

async function recoversSavedAllocation() {
  await choose();
  const saved = await prepare(777);
  const append = context.nats.store.append.bind(context.nats.store);
  async function loseReply(command: Parameters<typeof append>[0]) {
    const result = await append(command);
    expect(result.status).toBe('appended');
    return { status: 'unavailable' as const, cause: new Error('Lost reply') };
  }
  vi.spyOn(context.nats.store, 'append').mockImplementationOnce(loseReply);
  await expect(allocateChildRoot(context.options, actor, 'alice', saved.input, 1, selected))
    .rejects.toThrow();
  vi.restoreAllMocks();
  const rows = await history(context.nats.store, 'budget-test', 'test');
  const recorded = rows.at(-1)!;
  expect(recorded.event.type).toBe('budget.root_allowance_set');
  actor = new BudgetActor(context.nats.store, 'test');
  await actor.start();
  const before = await context.nats.store.head();
  const root = await allocateChildRoot(context.options, actor, 'alice', saved.input, 1, selected);
  const recordedBinding = budgetRootAllowanceSetDataSchema.parse(recorded.event.data);
  expect(root).toMatchObject(recordedBinding);
  expect(root.allowanceCents).toBe(777);
  await ready('replacement', 2);
  const changed = { ...selected, computerId: 'replacement', generation: 2 };
  await expect(allocateChildRoot(context.options, actor, 'alice', saved.input, 1, changed))
    .rejects.toThrow('Root binding conflict');
  expect(await context.nats.store.head()).toBe(before + 1);
}
it('recovers saved choices and cents after a lost reply and restart; changed bindings conflict',
  recoversSavedAllocation);

async function failedPreparationChecksAccess(removed: boolean) {
  await choose();
  const saved = await prepare();
  if (removed) {
    await context.append(`participation-${saved.input.conversationId}`, 'participant.removed',
      { conversationId: saved.input.conversationId, participantId: 'alice', removedBy: 'bob' });
  }
  const read = context.nats.store.readStream.bind(context.nats.store);
  const providerFailure = new Error('Provider failure canary');
  async function* unavailable(subject: string, from?: number, deadline?: number) {
    if (subject === 'provider-*') {
      throw providerFailure;
    }
    yield* read(subject, from, deadline);
  }
  vi.spyOn(context.nats.store, 'readStream').mockImplementation(unavailable);
  const before = await context.nats.store.head();
  const reason = removed ? 'Conversation refused' : 'Child preparation unavailable';
  const allocation = allocateChildRoot(context.options, actor, 'alice', saved.input, 1, selected);
  await expect(allocation).rejects.toThrow(reason);
  function keepsExpectedCause(error: Error) {
    if (removed) return error.cause === undefined;
    return error.cause === providerFailure;
  }
  await expect(allocation).rejects.toSatisfy(keepsExpectedCause);
  expect(await context.nats.store.head()).toBe(before);
}
it.each([false, true])('checks access after failed preparation, requester removed=%s',
  failedPreparationChecksAccess);

async function slowPreparation() {
  await choose();
  const saved = await prepare();
  const computerPosition = await context.nats.store.head('computer-helper');
  const read = context.nats.store.readStream.bind(context.nats.store);
  let elapsed = 0;
  const now = performance.now.bind(performance);
  function clock() {
    return now() + elapsed;
  }
  vi.spyOn(performance, 'now').mockImplementation(clock);
  const delayed = new Set<string>();
  async function* slow(subject: string, from?: number, deadline?: number) {
    if (!delayed.has(subject) && (subject === 'provider-*' || subject === 'computer-helper' ||
        (subject.startsWith('conversation-') && (from === undefined || from === 1)))) {
      elapsed += 2500;
      delayed.add(subject);
    }
    yield* read(subject, from, deadline);
  }
  vi.spyOn(context.nats.store, 'readStream').mockImplementation(slow);
  const root = await allocateChildRoot(context.options, actor, 'alice', saved.input, 1, selected);
  expect(root.allowanceCents).toBe(1000);
  expect(await context.nats.store.head('computer-helper')).toBe(computerPosition);
}
it('loads slow provider, computer and conversation history before the access window', slowPreparation);
