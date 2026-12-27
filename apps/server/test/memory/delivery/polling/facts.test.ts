/** @file Detect corrections and forgotten dependencies while ignoring unrelated facts. */

import '../../../support/memory/delivery/observation/process.ts';
import '../../../support/memory/delivery/observation/socket.ts';
import assert from 'node:assert/strict';
import { WebSocket } from 'ws';
import { expect, it, vi } from 'vitest';

import { memoryContextRecordedEventSchema } from '@opencrane/events-memory-context';
import { history } from '@opencrane/event-store/event-history';
import { readChatFacts } from '@opencrane/conversations-history-summary';

import { ActorId, SessionFrame } from '../../../conversations/examples.ts';
import { DeliveryExample } from '../examples.ts';
import { ContextExample } from '../../context/examples.ts';
import { NativeTool } from '../../tools/native-examples.ts';
import { correction, removal } from '../../withdrawal/examples.ts';
import { PollExample, PollTiming } from '../../../support/memory/delivery/polling/examples.ts';
import {
  nats, computer, link, scopeId, prepared, flush, append, writeFact, useDelivery,
} from '../../../support/memory/delivery/polling/installation.ts';
import {
  changed, poll, targetInterrupt, completionBeforeDetection,
} from '../../../support/memory/delivery/polling/turns.ts';

useDelivery();

/** Detect a private fact change without an explicit stop command. */
async function detectsPersonalChange(kind: typeof correction | typeof removal,
  memoryId: string = DeliveryExample.Fact)
{
  const appending = vi.spyOn(nats.store, 'append');
  await changed(kind, memoryId);
  await poll();

  /** Check that only the intended thread received the interruption. */
  function interrupted()
  {
    assert.equal(computer.calls.filter(targetInterrupt).length, 1);
  }
  await vi.waitFor(interrupted);
  await Promise.all([poll(), poll()]);
  const facts = await readChatFacts(nats.store, 'test', ContextExample.ChatId, ContextExample.TurnId);
  const memoryContextCheck = expect(facts.memoryContext);
  memoryContextCheck.toMatchObject({ status: ContextExample.Invalidated,
    references: [{ scopeId, memoryId: DeliveryExample.Fact, revision: 1 }], executionAvailable: false });

  /** Count only the appends that withdraw loaded Memory. */
  function isInvalidation(call: (typeof appending.mock.calls)[number])
  {
    const parsed = memoryContextRecordedEventSchema.safeParse(call[0].event);
    return parsed.success && parsed.data.data.action === ContextExample.Invalidated;
  }
  const writes = appending.mock.calls.filter(isInvalidation);
  assert.equal(writes.length, 1);
  const saved = memoryContextRecordedEventSchema.parse(writes[0]![0].event);
  const dataCheck = expect(saved.data);
  dataCheck.toEqual({ ...prepared, action: ContextExample.Invalidated,
    reason: ContextExample.Changed, scopePositions: [{ scopeId,
      position: await nats.store.head(`scope-${scopeId}`) }] });
  assert.equal(computer.calls.filter(targetInterrupt).length, 1);
  assert.equal(computer.grants.has(PollExample.Thread), false);
}
it.each([correction, removal] as const)(
  'detects a personal %s cause through polling without a notification', detectsPersonalChange);

/** Follow the changed fact through another fact that depends on it. */
async function detectsDependency(kind: typeof correction | typeof removal)
{
  await detectsPersonalChange(kind, 'root');
}
it.each([correction, removal] as const)(
  'detects a transitive dependency that was %s', detectsDependency);

/** Keep the active turn and reader after an unrelated edit. */
async function unrelatedChanges()
{
  await writeFact('independent');
  await changed(correction, 'independent');
  await append(DeliveryExample.Conversation, 'file.uploaded', { conversationId: ContextExample.ChatId,
    fileId: 'upload',
    uploadedBy: ActorId.Alice, name: 'file.txt', size: 1, sha256: 'a'.repeat(64),
    mime: 'text/plain', objectKey: 'test/chat/upload' });
  await poll();
  await poll();
  assert.equal(computer.calls.filter(targetInterrupt).length, 0);
  assert.equal(computer.grants.has(PollExample.Thread), true);
  assert.equal(link.socket.readyState, WebSocket.OPEN);
  const facts = await readChatFacts(nats.store, 'test', ContextExample.ChatId, ContextExample.TurnId);
  assert.equal(facts.memoryContext?.status, ContextExample.Loaded);
  assert.equal(facts.memoryContext?.events.size, 2);
}
it('preserves readers and running turns after unrelated facts and uploads', unrelatedChanges);

/** Withdraw a fact that was never delivered to the turn. */
async function forgetUnloadedFact(expired: boolean)
{
  if (expired) {
    vi.useFakeTimers({ toFake: ['Date'] });
    const expiresAt = Date.now() + 1000;
    await writeFact('unloaded', [], ActorId.Alice, new Date(expiresAt).toISOString());
    vi.setSystemTime(expiresAt);
  } else {
    await writeFact('unloaded');
  }
  await changed(removal, 'unloaded');
}

/** Locate the first event following the loaded scope snapshot. */
function afterInitialPosition(position: number)
{
  return position > 1;
}

/** Record where repeated checks start reading scope history. */
function observeScopeStarts()
{
  const read = nats.store.readStream.bind(nats.store);
  const starts: number[] = [];

  /** Capture read positions while letting the store serve its real history. */
  async function* observe(...args: Parameters<typeof read>)
  {
    if (args[0] === `scope-${scopeId}`) {
      starts.push(args[1]!);
    }
    yield* read(...args);
  }
  const readStreamSpy = vi.spyOn(nats.store, 'readStream');
  readStreamSpy.mockImplementation(observe);
  return starts;
}

/** Keep a safe turn and move the reading position past an unrelated withdrawal. */
async function advancesPastUnloadedForget(expired: boolean)
{
  const loadedPosition = await nats.store.head(`scope-${scopeId}`);
  await forgetUnloadedFact(expired);
  const forgottenPosition = await nats.store.head(`scope-${scopeId}`);
  const starts = observeScopeStarts();
  await poll();
  await poll();
  const filterCheck = expect(starts.filter(afterInitialPosition));
  filterCheck.toEqual([loadedPosition + 1, forgottenPosition + 1]);
  const unchanged = await readChatFacts(nats.store, 'test', ContextExample.ChatId, ContextExample.TurnId);
  assert.equal(unchanged.memoryContext?.status, ContextExample.Loaded);
  assert.equal(unchanged.memoryContext?.events.size, 2);
  assert.equal(computer.calls.filter(targetInterrupt).length, 0);
  assert.equal(computer.grants.has(PollExample.Thread), true);
  await detectsPersonalChange(removal);
  const filterCheckAgain = expect(starts.filter(afterInitialPosition));
  filterCheckAgain.toEqual([
    loadedPosition + 1, forgottenPosition + 1, forgottenPosition + 1,
  ]);
}
it.each([false, true])(
  'advances past an unloaded forget before detecting a loaded forget, expired=%s',
  advancesPastUnloadedForget);

/** Confirm an expired unrelated fact cannot hide a completed withdrawal. */
async function expiredForgetBeforeCompletedWithdrawal()
{
  const loadedPosition = await nats.store.head(`scope-${scopeId}`);
  await forgetUnloadedFact(true);
  const starts = observeScopeStarts();
  await completionBeforeDetection(false);
  const filterCheck = expect(starts.filter(afterInitialPosition));
  filterCheck.toEqual([loadedPosition + 1]);
  const rows = await history(nats.store, DeliveryExample.Conversation, 'test');
  const saved = memoryContextRecordedEventSchema.parse(rows.at(-1)!.event);
  const dataCheck = expect(saved.data);
  dataCheck.toEqual({ ...prepared, action: ContextExample.Invalidated,
    reason: ContextExample.Changed, scopePositions: [{ scopeId,
      position: await nats.store.head(`scope-${scopeId}`) }] });
}
it('clears completed output when an unrelated expired forget precedes the loaded forget',
  expiredForgetBeforeCompletedWithdrawal);

const pollConflicts = [
  NativeTool.Recall, PollExample.Completed, PollExample.Closed, PollExample.Lost,
] as const;

/** Rebuild the current decision after a competing event wins the append. */
async function reconcilesPollRace(kind: typeof pollConflicts[number])
{
  await changed();
  const appendSaved = nats.store.append.bind(nats.store);
  let attempts = 0;

  /** Save the competing event just before the original conditional append. */
  async function race(command: Parameters<typeof appendSaved>[0])
  {
    const parsed = memoryContextRecordedEventSchema.safeParse(command.event);
    if (!parsed.success || parsed.data.data.action !== ContextExample.Invalidated)
      return appendSaved(command);
    attempts++;
    if (attempts === 1) {
      if (kind === NativeTool.Recall) {
        const reference = await writeFact('later');
        await append(DeliveryExample.Conversation, ContextExample.Recorded, { ...prepared,
          action: ContextExample.Loaded, delivery: NativeTool.Recall, callDigest: 'a'.repeat(64),
          dispatchDigest: 'b'.repeat(64), byteCount: 10, additions: [reference],
          scopePositions: [{ scopeId, position: await nats.store.head(`scope-${scopeId}`) }] });
      }
      if (kind === PollExample.Completed) {
        computer.finish(PollExample.Thread);
        await flush();
        await link.settled();
      }
      if (kind === PollExample.Closed) {
        await append('participation-chat', 'conversation.closed',
          { conversationId: ContextExample.ChatId, closedBy: ActorId.Alice });
      }
    }
    const result = await appendSaved(command);
    if (kind === PollExample.Lost)
      throw new Error('Private append canary');
    return result;
  }
  const appendSpy = vi.spyOn(nats.store, 'append');
  appendSpy.mockImplementation(race);
  await Promise.all([poll(), poll()]);
  await poll();
  await poll();
  const cold = { readStream: nats.store.readStream.bind(nats.store), clock: nats.store.clock };
  const before = [...computer.calls];
  const facts = await readChatFacts(cold, 'test', ContextExample.ChatId, ContextExample.TurnId);
  const callsCheck = expect(computer.calls);
  callsCheck.toEqual(before);
  const evidence = facts.memoryContext!;
  let invalidations = 0;
  for (const encoded of evidence.events.values()) {
    const recorded = memoryContextRecordedEventSchema.parse(JSON.parse(encoded));
    if (recorded.data.action === ContextExample.Invalidated) {
      invalidations++;
    }
  }
  assert.equal(invalidations, 1);
  assert.equal(attempts, kind === NativeTool.Recall || kind === PollExample.Completed ? 2 : 1);
  assert.equal(computer.calls.filter(targetInterrupt).length, kind === PollExample.Completed ? 0 : 1);
  assert.equal(computer.grants.has(PollExample.Thread), false);
  if (kind === NativeTool.Recall)
    assert.equal(evidence.references.length, 2);
  if (kind === PollExample.Completed || kind === PollExample.Closed)
    assert.equal(evidence.status, ContextExample.Ended);
  computer.channel.notification({ method: 'item/agentMessage/delta',
    params: { threadId: PollExample.Thread, itemId: 'late', delta: 'late-private-canary' } });
  let leaked = false;

  /** Look for an unintended replay of private text. */
  function inspect(raw: Buffer)
  {
    const message = raw.toString();
    if (message.includes('late-private-canary'))
    leaked = true;
  }
  link.socket.on('message', inspect);
  link.socket.send(JSON.stringify({ type: SessionFrame.Resume, since: 0 }));
  await flush();
  assert.equal(leaked, false);
}
it.each(pollConflicts)(
  'reconciles a %s append race before clearing the affected thread', reconcilesPollRace);

/** Replay only the needed scope changes on the next poll. */
async function boundedCatchUp()
{
  const loadedPosition = await nats.store.head(`scope-${scopeId}`);
  for (let index = 0; index < 128; index++) {
    await writeFact(`unrelated-${index}`);
  }
  const pageEnd = await nats.store.head(`scope-${scopeId}`);
  await changed();
  const read = nats.store.readStream.bind(nats.store);
  const starts: number[] = [];

  /** Capture read positions while letting the store serve its real history. */
  async function* observe(...args: Parameters<typeof read>)
  {
    if (args[0] === `scope-${scopeId}`) {
      starts.push(args[1]!);
      const remaining = expect(args[2]! - performance.now());
      remaining.toBeLessThanOrEqual(PollTiming.ReadTimeoutMs);
    }
    yield* read(...args);
  }
  const readStreamSpy = vi.spyOn(nats.store, 'readStream');
  readStreamSpy.mockImplementation(observe);
  await poll();
  const filterCheck = expect(starts.filter(afterInitialPosition));
  filterCheck.toEqual([loadedPosition + 1]);
  assert.equal(computer.calls.filter(targetInterrupt).length, 0);
  await poll();
  const filterCheckAgain = expect(starts.filter(afterInitialPosition));
  filterCheckAgain.toEqual([loadedPosition + 1, pageEnd + 1]);
  assert.equal(computer.calls.filter(targetInterrupt).length, 1);
}
it('catches lost notifications in bounded pages from the saved load position', boundedCatchUp);

/** Retain the reader until a later poll can confirm the change. */
async function failedScopeRead(stalled: boolean)
{
  await changed();
  const entered = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  const read = nats.store.readStream.bind(nats.store);

  /** Simulate the transport or history failure under test. */
  async function* fail(...args: Parameters<typeof read>)
  {
    if (args[0] === `scope-${scopeId}`) {
      for await (const row of read(...args)) yield row;
      entered.resolve();
      if (stalled)
        await release.promise;
      throw new Error('Private read canary');
    }
    yield* read(...args);
  }
  const reading = vi.spyOn(nats.store, 'readStream');
  reading.mockImplementation(fail);
  const before = performance.now();
  const pending = poll();
  await entered.promise;
  try {
    await pending;
    assert.ok(performance.now() - before < PollTiming.StalledReadMs);
    const facts = await readChatFacts(nats.store, 'test', ContextExample.ChatId, ContextExample.TurnId);
    assert.equal(facts.memoryContext?.status, ContextExample.Loaded);
    assert.equal(facts.memoryContext?.events.size, 2);
    assert.equal(computer.calls.filter(targetInterrupt).length, 0);
  } finally {
    reading.mockRestore();
    release.resolve();
  }
  await poll();
  assert.equal(computer.calls.filter(targetInterrupt).length, 1);
}
it.each([false, true])('retries an unsuccessful scope read, stalled=%s', failedScopeRead,
  PollTiming.StalledCaseMs);

/** Check references added after the previous scope scan. */
async function recallAfterEarlierPoll()
{
  const reference = await writeFact('independent');
  const position = await nats.store.head(`scope-${scopeId}`);
  await changed(removal, 'independent');
  await poll();
  assert.equal(computer.calls.filter(targetInterrupt).length, 0);
  await append(DeliveryExample.Conversation, ContextExample.Recorded, { ...prepared,
    action: ContextExample.Loaded, delivery: NativeTool.Recall, callDigest: 'a'.repeat(64),
    dispatchDigest: 'b'.repeat(64), byteCount: 10, additions: [reference],
    scopePositions: [{ scopeId, position }] });
  await poll();
  assert.equal(computer.calls.filter(targetInterrupt).length, 1);
  const facts = await readChatFacts(nats.store, 'test', ContextExample.ChatId, ContextExample.TurnId);
  const memoryContextCheck = expect(facts.memoryContext);
  memoryContextCheck.toMatchObject({ status: ContextExample.Invalidated, recallCalls: 1 });
  assert.equal(facts.memoryContext?.references.length, 2);
}
it('rechecks an earlier cause when a competing recall saves more references', recallAfterEarlierPoll);
