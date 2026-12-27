/** @file Check which facts and calls have been recorded before returning text. */

import assert from 'node:assert/strict';
import { expect, it, vi } from 'vitest';
import { dirname } from 'node:path';

import { until } from '@opencrane/authz-fixture';
import { localUsageReporter } from '@opencrane/budgets-settlement/usage';
import { ingestUsage } from '@opencrane/models-gateway-runtime';
import { history } from '@opencrane/event-store/event-history';
import { memoryKeys } from '@opencrane/projections-memory-key-custody';
import { readChatFacts } from '@opencrane/conversations-history-summary';
import { memoryContextRecordedEventSchema } from '@opencrane/events-memory-context';
import { messageObjectSchema } from '@opencrane/protocol-json';

import { ActorId } from '../../conversations/examples.ts';
import { ContextExample } from '../context/examples.ts';
import {
  MemoryTool, MemoryScope, MemoryStream, MemoryExample,
} from '../mcp/examples.ts';
import { DispatchExample } from '../../support/memory/dispatch/examples.ts';
import {
  setup, backendRequests, scopeId, route, call, headers, useMemoryDispatch,
  prepareRecall, recallCall, directRecall, savedContext, seedRecallFact, memoryPass,
  dispatchMemory,
} from '../../support/memory/dispatch/installation.ts';

useMemoryDispatch();

/** Check that a text reply follows a durable record of the load. */
async function recordsBeforeDelivery()
{
  await seedRecallFact();
  const append = setup.nats.store.append.bind(setup.nats.store);
  const stages: string[] = [];

  /** Capture the order of writes while preserving the original append. */
  async function observe(command: Parameters<typeof append>[0])
  {
    const parsed = memoryContextRecordedEventSchema.safeParse(command.event);
    if (parsed.success) {
      stages.push(parsed.data.data.action);
      const stringifyCheck = expect(JSON.stringify(command.event));
      stringifyCheck.not.toContain('Private canary');
    }
    return append(command);
  }
  const spy = vi.spyOn(setup.nats.store, 'append');
  spy.mockImplementation(observe);
  try {
    const response = await directRecall('first');
    assert.equal(response.statusCode, 200, response.body);
    const bodyCheck = expect(response.body);
    bodyCheck.toContain('Private canary');
    const stagesCheck = expect(stages);
    stagesCheck.toEqual([ContextExample.Prepared, ContextExample.Loaded]);
    const expected = { memoryContext: { recallCalls: 1, references: [
      { scopeId, memoryId: DispatchExample.PrivateFact, revision: 1 }], executionAvailable: false } };
    const savedContextCheck = expect(await savedContext());
    savedContextCheck.toMatchObject(expected);
    const cold = { readStream: setup.nats.store.readStream.bind(setup.nats.store),
      clock: setup.nats.store.clock };
    const readChatFactsCheck = expect(await readChatFacts(cold, MemoryExample.Silo,
      MemoryExample.Conversation, MemoryExample.Turn));
    readChatFactsCheck.toMatchObject(expected);
  } finally {
    spy.mockRestore();
  }
}
it('records complete text-free evidence before returning recalled text', recordsBeforeDelivery);

/** Withhold text when the service cannot confirm a required write. */
async function uncertainEvidence(
  stage: typeof ContextExample.Prepared | typeof ContextExample.Loaded | typeof DispatchExample.Saved,
)
{
  await seedRecallFact();
  const append = setup.nats.store.append.bind(setup.nats.store);

  /** Drop the reply at the selected stage of recording the recall. */
  async function lose(command: Parameters<typeof append>[0])
  {
    const parsed = memoryContextRecordedEventSchema.safeParse(command.event);
    const action = parsed.success ? parsed.data.data.action : undefined;
    if (action === stage || (stage === DispatchExample.Saved && action === ContextExample.Loaded)) {
      if (stage === DispatchExample.Saved) {
        await append(command);
      }
      return { status: DispatchExample.Unavailable, cause: new Error('Lost append reply') };
    }
    return append(command);
  }
  const spy = vi.spyOn(setup.nats.store, 'append');
  spy.mockImplementation(lose);
  try {
    const response = await directRecall('uncertain');
    assert.equal(response.statusCode, 403);
    const bodyCheck = expect(response.body);
    bodyCheck.not.toContain('Private canary');
    const bodyCheckAgain = expect(response.body);
    bodyCheckAgain.not.toContain('recallProof');
  } finally {
    spy.mockRestore();
  }
  if (stage === DispatchExample.Saved) {
    assert.equal((await savedContext()).memoryContext?.references.length, 1);
    assert.equal((await directRecall('uncertain')).statusCode, 403);
  }
}
it.each([ContextExample.Prepared, ContextExample.Loaded, DispatchExample.Saved] as const)(
  'releases no text or proof after uncertain %s evidence', uncertainEvidence);

/** Enforce the call limit even for an empty recall. */
async function refusesRepeatedCalls()
{
  for (let index = 0; index < 4; index++) {
    const response = await directRecall(`empty-${index}`);
    assert.equal(response.statusCode, 200, response.body);
  }
  assert.equal((await directRecall('empty-0')).statusCode, 403);
  assert.equal((await directRecall('empty-4')).statusCode, 403);
  assert.equal((await savedContext()).memoryContext?.recallCalls, 4);
}
it('counts empty replies and refuses repeats and a fifth recall', refusesRepeatedCalls);

/** Recheck keys, expiry and closure before releasing recalled text. */
async function changesAfterLoad(
  change: typeof DispatchExample.Key | typeof MemoryExample.Expiry | typeof DispatchExample.Close,
)
{
  await seedRecallFact();
  const append = setup.nats.store.append.bind(setup.nats.store);
  let restoreClock: (() => void) | undefined;

  /** Alter the source while the loaded event is being confirmed. */
  async function changeAfterAppend(command: Parameters<typeof append>[0])
  {
    const saved = await append(command);
    const parsed = memoryContextRecordedEventSchema.safeParse(command.event);
    if (parsed.success && parsed.data.data.action === ContextExample.Loaded) {
      if (change === DispatchExample.Key) {
        const keys = memoryKeys(dirname(setup.options.configFile));
        const identity = { silo: MemoryExample.Silo, scopeId, scopeKind: MemoryScope.Person,
          ownerId: ActorId.Alice, memoryId: DispatchExample.PrivateFact, revision: 1 };
        keys.delete(identity);
      } else if (change === MemoryExample.Expiry) {
        const expired = Date.now() + 3000;
        const clock = vi.spyOn(Date, 'now');
        clock.mockReturnValue(expired);

        /** Put the clock back after the simulated expiry. */
        function restore()
        {
          clock.mockRestore();
        }
        restoreClock = restore;
      } else {
        const closed = { conversationId: MemoryExample.Conversation, closedBy: ActorId.Alice };
        await setup.append('participation-conversation', MemoryExample.ConversationClosed, closed);
      }
    }
    return saved;
  }
  const spy = vi.spyOn(setup.nats.store, 'append');
  spy.mockImplementation(changeAfterAppend);
  try {
    const response = await directRecall('changed');
    assert.equal(response.statusCode, 403);
    const bodyCheck = expect(response.body);
    bodyCheck.not.toContain('Private canary');
    assert.equal((await savedContext()).memoryContext?.references.length, 1);
  } finally {
    spy.mockRestore();
    restoreClock?.();
  }
}
it.each([DispatchExample.Key, MemoryExample.Expiry, DispatchExample.Close] as const)(
  'withholds a saved recall when %s changes before release', changesAfterLoad);

/** Hold back a reply until the load has been recorded. */
async function waitsForEvidence()
{
  const append = setup.nats.store.append.bind(setup.nats.store);
  const entered = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();

  /** Pause the append so the test can inspect whether a reply was released. */
  async function holdLoaded(command: Parameters<typeof append>[0])
  {
    const parsed = memoryContextRecordedEventSchema.safeParse(command.event);
    if (parsed.success && parsed.data.data.action === ContextExample.Loaded) {
      entered.resolve();
      await release.promise;
    }
    return append(command);
  }
  let delivered = false;

  /** Mark the reply as complete and retain it for the final checks. */
  function received(response: Awaited<ReturnType<typeof directRecall>>)
  {
    delivered = true;
    return response;
  }
  const spy = vi.spyOn(setup.nats.store, 'append');
  spy.mockImplementation(holdLoaded);
  const answer = directRecall('pending');
  const pending = answer.then(received);
  try {
    await entered.promise;
    assert.equal(delivered, false);
    release.resolve();
    assert.equal((await pending).statusCode, 200);
  } finally {
    release.resolve();
    spy.mockRestore();
  }
}
it('waits for the loaded append before completing the recall reply', waitsForEvidence);

const closeOrders = [DispatchExample.BeforePreparation, DispatchExample.BeforeLoad,
  DispatchExample.AfterLoad] as const;

/** Rebuild the closed turn without restoring access to recalled text. */
async function replaysRecallClosedDuringAppend(order: typeof closeOrders[number])
{
  await seedRecallFact();
  const append = setup.nats.store.append.bind(setup.nats.store);
  const stages: string[] = [];
  let closed = false;

  /** End the session that permitted the request. */
  async function closeConversation()
  {
    const data = { conversationId: MemoryExample.Conversation, closedBy: ActorId.Alice };
    await setup.append('participation-conversation', MemoryExample.ConversationClosed, data);
    closed = true;
    stages.push('closed');
    const savedContextCheck = expect(await savedContext());
    savedContextCheck.toMatchObject({ turnEnded: false, conversationClosed: true });
  }

  /** Close the session at the selected point in the append. */
  async function raceClose(command: Parameters<typeof append>[0])
  {
    const parsed = memoryContextRecordedEventSchema.safeParse(command.event);
    if (!parsed.success) {
      return append(command);
    }
    const action = parsed.data.data.action;
    if (order === `before ${action}`) {
      await closeConversation();
    }
    const saved = await append(command);
    assert.equal(saved.status, 'appended');
    stages.push(action);
    if (order === DispatchExample.AfterLoad && action === ContextExample.Loaded) {
      await closeConversation();
    }
    return saved;
  }
  const spy = vi.spyOn(setup.nats.store, 'append');
  spy.mockImplementation(raceClose);
  try {
    const response = await directRecall('closing');
    assert.equal(closed, true);
    assert.equal(response.statusCode, 403);
    const envelope = messageObjectSchema.parse(response.json());
    const jsonCheck = expect(envelope);
    jsonCheck.toEqual({ status: MemoryExample.Refused });
    const bodyCheck = expect(response.body);
    bodyCheck.not.toContain('Private canary');
    const bodyCheckAgain = expect(response.body);
    bodyCheckAgain.not.toContain('recallProof');
    let expectedStages = [ContextExample.Prepared, ContextExample.Loaded, 'closed'];
    let references = [{ scopeId, memoryId: DispatchExample.PrivateFact, revision: 1 }];
    let recallCalls = 1;
    if (order === DispatchExample.BeforePreparation) {
      expectedStages = ['closed', ContextExample.Prepared];
      references = [];
      recallCalls = 0;
    } else if (order === DispatchExample.BeforeLoad) {
      expectedStages = [ContextExample.Prepared, 'closed', ContextExample.Loaded];
    }
    const stagesCheck = expect(stages);
    stagesCheck.toEqual(expectedStages);
    const expected = { turnEnded: false, conversationClosed: true, memoryContext: {
      status: ContextExample.Ended, reason: ContextExample.Ended, references, recallCalls,
        executionAvailable: false } };
    // Use the writer's cached summary and a separate store identity for cold replay.
    const cold = { readStream: setup.nats.store.readStream.bind(setup.nats.store),
      clock: setup.nats.store.clock };
    const warmCheck = expect.soft(await savedContext());
    warmCheck.toMatchObject(expected);
    const fromEvents = await readChatFacts(cold, MemoryExample.Silo, MemoryExample.Conversation,
      MemoryExample.Turn);
    const replayCheck = expect.soft(fromEvents);
    replayCheck.toMatchObject(expected);
    const afterClose = await prepareRecall(setup, recallCall('after-close'));
    assert.equal(afterClose.response.statusCode, 403);
    const after = messageObjectSchema.parse(afterClose.response.json());
    const jsonCheckAgain = expect(after);
    jsonCheckAgain.toEqual({ status: MemoryExample.Refused });
    const stagesCheckAgain = expect(stages);
    stagesCheckAgain.toEqual(expectedStages);
  } finally {
    spy.mockRestore();
  }
}
it.each(closeOrders)('retains ended recall accounting when closure lands %s',
  replaysRecallClosedDuringAppend);

/** Reject outstanding calls and preserve any charges when a session ends. */
async function refusesCallsAfterClose(subject: string)
{
  const permit = await memoryPass(call, MemoryTool.Recall);
  assert.equal((await setup.call()).status, 200);
  assert.equal(setup.received(), 1);
  const reservations = setup.actor.state.reservations.length;
  const dispatches = setup.actor.state.dispatches.length;
  const received = backendRequests;
  await setup.append(subject, MemoryExample.ConversationClosed, {
    conversationId: MemoryExample.Conversation, closedBy: ActorId.Alice,
  });
  const model = await setup.call();
  assert.equal(model.status, 403, model.text);
  const memory = await setup.call(headers, call, route);
  assert.equal(memory.status, 403, memory.text);
  const dispatched = await dispatchMemory(permit, call);
  assert.equal(dispatched.status, 403, await dispatched.text());
  assert.equal(backendRequests, received);
  assert.equal(setup.received(), 1);
  assert.equal(setup.actor.state.reservations.length, reservations);
  assert.equal(setup.actor.state.dispatches.length, dispatches);
  const reservationId = setup.actor.state.reservations[0]!.id;

  /** Account for usage from a call already in progress. */
  async function settleUsage()
  {
    const usageReporter = localUsageReporter(setup.actor);
    await ingestUsage(usageReporter, setup.options.usageFile);
    const effects = await history(setup.nats.store, `effect-${reservationId}`, MemoryExample.Silo);
    for (const row of effects) {
      if (row.event.type === DispatchExample.Observed) {
        await setup.actor.settleRecorded(reservationId, row.event.id);
      }
    }
    return setup.actor.state.reservations[0]?.settledCents !== undefined;
  }
  // Run the normal settlement command while this fixture's background worker is paused.
  await until(settleUsage);
  await settleUsage();
  const settled = expect(setup.actor.state.reservations[0]?.settledCents);
  settled.toBeGreaterThan(0);
  let settlements = 0;
  for await (const row of setup.nats.store.readStream('budget-test')) {
    if (row.event.type === DispatchExample.Settled)
      settlements++;
  }
  assert.equal(settlements, 1);
}
it.each([MemoryStream.Conversation, 'participation-conversation'])(
  'refuses new model and memory calls after %s closes and settles dispatched usage once',
  refusesCallsAfterClose);

/** Check that a stopped root revokes the right to call Memory. */
async function refusesStoppedRootMemory(
  reason: typeof DispatchExample.Stopped | typeof DispatchExample.Exhausted,
)
{
  const binding = { requesterId: ActorId.Alice, conversationId: MemoryExample.Conversation,
    turnId: MemoryExample.Turn,
    threadId: 'thread', assistantId: MemoryExample.Assistant, computerId: MemoryExample.Computer,
      generation: 1,
    payingGroupId: MemoryExample.PersonalPayer, allowanceCents: 1000 };
  const root = await setup.actor.setRootAllowance(binding);
  const permit = await memoryPass(call, MemoryTool.Recall);
  if (reason === DispatchExample.Stopped) {
    const subject = MemoryStream.Conversation;
    const payload = { conversationId: MemoryExample.Conversation, turnId: MemoryExample.Turn,
      requestedBy: ActorId.Alice };
    await setup.append(subject, 'agent.turn_stop_requested', payload);
    const position = await setup.nats.store.head(subject);
    await setup.actor.stopRoot(root.rootId, DispatchExample.Stopped, subject, position);
  } else {
    // A historical root stop still prohibits access even without a conversation stop.
    const data = { rootId: root.rootId, reason, attemptedBoundCents: 1001, availableCents: 1000 };
    await setup.append('budget-test', 'budget.root_stopped', data);
    await setup.restartActor();
  }
  const before = await setup.nats.store.head();
  const beforeRequests = backendRequests;
  assert.equal((await dispatchMemory(permit, call)).status, 403);
  assert.equal(backendRequests, beforeRequests);
  assert.equal(await setup.nats.store.head(), before);
  const response = await setup.call(headers, call, route);
  assert.equal(response.status, 403);
  assert.equal(backendRequests, beforeRequests);
}
it.each([DispatchExample.Stopped, DispatchExample.Exhausted] as const)(
  'refuses an old memory permit and a new grant after root %s', refusesStoppedRootMemory);
