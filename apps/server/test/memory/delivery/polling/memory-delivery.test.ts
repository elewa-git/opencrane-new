/** @file Keep stops for one private turn from interrupting other sessions or replacement Computers. */

import '../../../support/memory/delivery/observation/process.ts';
import '../../../support/memory/delivery/observation/socket.ts';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { z } from 'zod';
import { expect, it, vi } from 'vitest';
import type { Data } from 'ws';

import { history } from '@opencrane/event-store/event-history';
import { readChatFacts } from '@opencrane/conversations-history-summary';
import { invalidateMemoryContext } from '@opencrane/memory-turn-privacy/withdrawal';

import { ActorId, SharedEvent, MessageField } from '../../../conversations/examples.ts';
import { DeliveryExample } from '../examples.ts';
import { ContextExample } from '../../context/examples.ts';
import { NativeTool } from '../../tools/native-examples.ts';
import { correction, removal } from '../../withdrawal/examples.ts';
import { PollExample, PollTiming } from '../../../support/memory/delivery/polling/examples.ts';
import {
  nats, computer, link, processor, sessions, readMessage, opening, scopeId, prepared,
  flush, append, writeFact, useDelivery,
  observeFrames,
} from '../../../support/memory/delivery/polling/installation.ts';
import {
  changed, invalidated, poll, targetInterrupt, otherTurn, holdHistory, startReplacement,
} from '../../../support/memory/delivery/polling/turns.ts';

useDelivery();

/** Renew an existing native thread without delivering private input again. */
async function renewsNumberedNativeStart()
{
  const before = await readChatFacts(nats.store, 'test', ContextExample.ChatId, ContextExample.TurnId);
  const rows = await history(nats.store, DeliveryExample.Conversation, 'test');

  /** Locate the first report that the Computer started the turn. */
  function isStart(row: typeof rows[number])
  {
    return row.event.type === SharedEvent.TurnStarted;
  }
  const start = rows.find(isStart);
  assert.ok(start?.event.report);
  assert.ok(start.event.report.sequence > 0);
  const reports: ReturnType<typeof readMessage>[] = [];

  /** Record each complete bridge report for comparison with the saved sequence. */
  function receive(raw: Buffer)
  {
    reports.push(readMessage(raw.toString()));
  }
  link.socket.on('message', receive);
  const send = observeFrames(link.socket);
  const renewed = await computer.channel.renew(PollExample.Thread);
  assert.equal(renewed, undefined);
  await link.settled();
  const report = { type: SharedEvent.TurnStarted,
    sequence: start.event.report.sequence, turnId: ContextExample.TurnId, threadId: PollExample.Thread };
  const savedReports = expect(reports);
  savedReports.toContainEqual(expect.objectContaining(report));
  const sentOnce = expect(send);
  sentOnce.toHaveBeenCalledTimes(1);
  const text = z.string();
  const raw = text.parse(send.mock.calls[0]![0]);
  const reply = readMessage(raw);
  const replyCheck = expect(reply);
  replyCheck.toMatchObject({ type: ContextExample.Acknowledged });
  const credential = z.object({ token: text.min(1) });
  const grant = credential.parse(reply);
  assert.ok(grant.token);
  const replyCheckAgain = expect(reply);
  replyCheckAgain.not.toHaveProperty('initialInput');
  replyCheckAgain.not.toHaveProperty('refused');
  assert.equal(computer.grants.has(PollExample.Thread), true);

  /** Count native starts for the original thread only. */
  function isNativeStart(call: string)
  {
    return call === PollExample.NativeStart;
  }
  assert.equal(computer.calls.filter(isNativeStart).length, 1);
  const after = await readChatFacts(nats.store, 'test', ContextExample.ChatId, ContextExample.TurnId);
  const memoryContextCheck = expect(after.memoryContext);
  memoryContextCheck.toEqual(before.memoryContext);
}
it('renews the real numbered native start without resending initial memory',
  renewsNumberedNativeStart);

/** Interrupt an active thread after a saved correction or withdrawal. */
async function deliversSavedInvalidation(kind: typeof correction | typeof removal)
{
  await invalidated(kind);
  await poll();

  /** Check that only the intended thread received the interruption. */
  function interrupted()
  {
    assert.equal(computer.calls.filter(targetInterrupt).length, 1);
  }
  await vi.waitFor(interrupted);
  await Promise.all([poll(), poll()]);
  assert.equal(computer.calls.filter(targetInterrupt).length, 1);
  assert.equal(computer.grants.has(PollExample.Thread), false);
}
it.each([correction, removal] as const)(
  'delivers saved %s invalidation through the recording bridge', deliversSavedInvalidation);

/** Deliver a failed interruption on a later poll without another event. */
async function retriesSend()
{
  await invalidated();

  /** Simulate the transport or history failure under test. */
  function fail()
  {
    throw new Error('private transport canary');
  }
  const sendSpy = observeFrames(link.socket);
  sendSpy.mockImplementationOnce(fail);
  await link.memory.poll(ContextExample.ChatId);
  assert.equal(computer.calls.filter(targetInterrupt).length, 0);
  await poll();

  /** Check that only the intended thread received the interruption. */
  function interrupted()
  {
    assert.equal(computer.calls.filter(targetInterrupt).length, 1);
  }
  await vi.waitFor(interrupted);
}
it('retries failed delivery on the next poll without new events', retriesSend);

/** Verify that an unrelated session keeps its own grant. */
async function preservesOther(requesterId: string)
{
  await otherTurn(requesterId);
  let memoryId = 'independent';
  if (requesterId === ActorId.Bob)
    memoryId = DeliveryExample.Fact;
  const reference = await writeFact(memoryId, [], requesterId);
  const other = { ...prepared, conversationId: 'other', turnId: 'other-turn',
    requesterId, threadId: 'thread-2' };
  await append('conversation-other', ContextExample.Recorded, other);
  await append('conversation-other', ContextExample.Recorded, { ...other,
    action: ContextExample.Loaded, delivery: 'initial', additions: [reference], byteCount: 50,
    scopePositions: [{ scopeId: reference.scopeId,
      position: await nats.store.head(`scope-${reference.scopeId}`) }] });
  await changed();
  await poll();

  /** Check that only the intended thread received the interruption. */
  function interrupted()
  {
    assert.equal(computer.calls.filter(targetInterrupt).length, 1);
  }
  await vi.waitFor(interrupted);
  assert.equal(computer.grants.has('thread-2'), true);
  const callsCheck = expect(computer.calls);
  callsCheck.not.toContain('turn/interrupt:thread-2');
  const openingCheck = expect(opening);
  openingCheck.not.toHaveBeenCalled();
  const facts = await readChatFacts(nats.store, 'test', 'other', 'other-turn');
  assert.equal(facts.memoryContext?.status, ContextExample.Loaded);
}
it.each([ActorId.Alice, ActorId.Bob])('preserves %s in another private session', preservesOther);

/** Replace the assigned Computer with a new generation. */
async function replaceGeneration()
{
  await append('computer-assistant', 'computer.claimed', { assistantId: NativeTool.Assistant,
    computerId: 'computer', sandboxUid: 'replacement', generation: 2, tokenId: 'token:new' });
  await append('computer-assistant', 'computer.ready', { assistantId: NativeTool.Assistant,
    computerId: 'computer', generation: 2, podUid: 'replacement' });
}

/** Never send an old stop to a replacement Computer. */
async function refusesReplacement()
{
  await changed();
  await replaceGeneration();
  await poll();
  assert.equal(computer.calls.filter(targetInterrupt).length, 0);
  assert.equal(computer.grants.has(PollExample.Thread), true);
}
it('does not send an old invalidation to a replacement computer generation', refusesReplacement);

const historyChanges = [
  PollExample.Generation, PollExample.Terminal, PollExample.Disconnect,
] as const;

/** Test a replacement, closure or disconnect during the history read. */
async function changesDuringHistory(change: typeof historyChanges[number])
{
  await invalidated();
  const held = holdHistory();
  const pending = link.memory.poll(ContextExample.ChatId);
  await held.entered;
  try {
    void processor.pollMemory(sessions);
    assert.equal(held.count(), 1);
    if (change === PollExample.Generation)
      await replaceGeneration();
    if (change === PollExample.Terminal) {
      computer.finish(PollExample.Thread);
      await flush();
    }
    if (change === PollExample.Disconnect) {
      link.socket.terminate();
      await once(link.socket, 'close');
    }
  } finally {
    held.release();
  }
  await pending;
  if (change !== PollExample.Disconnect)
    await flush();
  assert.equal(computer.calls.filter(targetInterrupt).length, 0);
  const openingCheck = expect(opening);
  openingCheck.not.toHaveBeenCalled();
}
it.each(historyChanges)(
  'rechecks %s after awaited history', changesDuringHistory);

/** Let independent sessions and shutdown proceed during a stalled read. */
async function doesNotBlockOther()
{
  await otherTurn();
  const other = { ...prepared, conversationId: 'other', turnId: 'other-turn', threadId: 'thread-2' };
  await append('conversation-other', ContextExample.Recorded, other);
  const position = await nats.store.head(`scope-${scopeId}`);
  await append('conversation-other', ContextExample.Recorded, { ...other,
    action: ContextExample.Loaded, delivery: 'initial', additions: [{ scopeId,
      memoryId: DeliveryExample.Fact, revision: 1 }],
    scopePositions: [{ scopeId, position }], byteCount: 50 });
  await invalidated();
  const causes = await history(nats.store, `scope-${scopeId}`, 'test');
  const request = { conversationId: 'other', turnId: 'other-turn', threadId: 'thread-2',
    inputGeneration: prepared.inputGeneration, causeId: causes.at(-1)!.event.id };
  const invalidateMemoryContextCheck = expect(await invalidateMemoryContext({ silo: 'test',
    store: nats.store }, request));
  invalidateMemoryContextCheck
    .toMatchObject({ status: ContextExample.Invalidated });
  const held = holdHistory();
  void processor.pollMemory(sessions);
  await held.entered;
  try {

    /** Check that only the intended thread received the interruption. */
    function interrupted()
    {
      const callsCheck = expect(computer.calls);
    callsCheck.toContain('turn/interrupt:thread-2');
    }
    await vi.waitFor(interrupted);
    assert.equal(computer.calls.filter(targetInterrupt).length, 0);
    link.socket.terminate();
    await once(link.socket, 'close');
  } finally {
    held.release();
  }
  await link.memory.poll(ContextExample.ChatId);
  const openingCheck = expect(opening);
  openingCheck.not.toHaveBeenCalled();
}
it('keeps other conversation checks and connection shutdown independent of stalled history',
  doesNotBlockOther);

/** Rebuild without repeating effects and deliver after unrelated events. */
async function replayAndUnrelated()
{
  await append(DeliveryExample.Conversation, 'file.uploaded', { conversationId: ContextExample.ChatId,
    fileId: 'upload',
    uploadedBy: ActorId.Alice, name: 'file.txt', size: 1, sha256: 'a'.repeat(64),
    mime: 'text/plain', objectKey: 'test/chat/upload' });
  const encrypted = ({ utterance: 'Independent human message' });
  await append(DeliveryExample.Conversation, 'message.posted', { conversationId: ContextExample.ChatId,
    authorId: ActorId.Alice, authorKind: MessageField.Human, contentType: MessageField.Text, ...encrypted });
  await invalidated();
  const before = [...computer.calls];
  const cold = { readStream: nats.store.readStream.bind(nats.store), clock: nats.store.clock };
  const facts = await readChatFacts(cold, 'test', ContextExample.ChatId, ContextExample.TurnId);
  assert.equal(facts.memoryContext?.status, ContextExample.Invalidated);
  const callsCheck = expect(computer.calls);
  callsCheck.toEqual(before);
  await poll();

  /** Check that only the intended thread received the interruption. */
  function interrupted()
  {
    assert.equal(computer.calls.filter(targetInterrupt).length, 1);
  }
  await vi.waitFor(interrupted);
  assert.equal(link.socket.readyState, link.socket.OPEN);
}
it('replays without effects and delivers despite unrelated uploads and human messages',
  replayAndUnrelated);

/** Let concurrent polls wait for the same pending interruption. */
async function racingPollsShareInterrupt()
{
  await invalidated();
  const removing = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  const grant = computer.driver.grant.bind(computer.driver);

  /** Keep a stop unfinished while the second poll runs. */
  async function heldRemoval(...args: Parameters<typeof grant>)
  {
    await grant(...args);
    if (args[0] === PollExample.Thread && !args[2]) {
      removing.resolve();
      await release.promise;
    }
  }
  computer.driver.grant = heldRemoval;
  try {
    await poll();
    await removing.promise;
    await Promise.all([poll(), poll()]);
    assert.equal(computer.calls.filter(targetInterrupt).length, 0);
  } finally {
    release.resolve();
  }

  /** Check that only the intended thread received the interruption. */
  function interrupted()
  {
    assert.equal(computer.calls.filter(targetInterrupt).length, 1);
  }
  await vi.waitFor(interrupted);
}
it('shares an in-flight interruption across repeated and racing polls', racingPollsShareInterrupt);

/** Confirm a late stop applies to the old turn only. */
async function delayedStopPreservesReplacement()
{
  await invalidated();
  const send = link.socket.send.bind(link.socket);
  let delayed: string | undefined;

  /** Postpone a stop until the Computer has replaced the turn. */
  function hold(data: Data)
  {
    if (typeof data === 'string' && data.includes('"type":"stop"'))
      delayed = data;
    else
      send(data);
  }
  const sending = observeFrames(link.socket);
  sending.mockImplementation(hold);
  await poll();
  assert.notEqual(delayed, undefined);
  computer.finish(PollExample.Thread);
  await flush();
  await link.settled();
  await startReplacement();
  sending.mockRestore();
  send(delayed!);
  await flush();
  assert.equal(computer.grants.has('thread-2'), true);
  const callsCheck = expect(computer.calls);
  callsCheck.not.toContain('turn/interrupt:thread-2');
}
it('keeps a replacement private turn running when an old Stop arrives late',
  delayedStopPreservesReplacement);

/** Give a later poll another chance when reading history stalls. */
async function boundsHistory()
{
  await invalidated();
  const held = holdHistory();
  const before = performance.now();
  const pending = link.memory.poll(ContextExample.ChatId);
  await held.entered;
  try {
    await pending;
    assert.ok(performance.now() - before < PollTiming.StalledReadMs);
    assert.equal(computer.calls.filter(targetInterrupt).length, 0);
  } finally {
    held.release();
  }
  await poll();

  /** Check that only the intended thread received the interruption. */
  function interrupted()
  {
    assert.equal(computer.calls.filter(targetInterrupt).length, 1);
  }
  await vi.waitFor(interrupted);
}
it('bounds a stalled history read and retries it on a later poll', boundsHistory, PollTiming.StalledCaseMs);
