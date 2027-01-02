/** @file Recheck the lifetime of a loaded fact before allowing private output to remain available. */

import '../../../support/memory/delivery/observation/process.ts';
import '../../../support/memory/delivery/observation/socket.ts';
import assert from 'node:assert/strict';
import { expect, it, vi } from 'vitest';

import { memoryContextRecordedEventSchema } from '@opencrane/events-memory-context';
import { history } from '@opencrane/event-store/event-history';
import { readChatFacts } from '@opencrane/conversations-history-summary';

import { ActorId, SessionFrame } from '../../../conversations/examples.ts';
import { DeliveryExample } from '../examples.ts';
import { ContextExample } from '../../context/examples.ts';
import { NativeTool } from '../../tools/native-examples.ts';
import { PollExample, PollTiming } from '../../../support/memory/delivery/polling/examples.ts';
import {
  nats, computer, link, opening, scopeId, prepared, flush, append, writeFact,
  useDelivery,
} from '../../../support/memory/delivery/polling/installation.ts';
import {
  poll, targetInterrupt, completionBeforePoll, loadExpiringReference,
} from '../../../support/memory/delivery/polling/turns.ts';

useDelivery();

/** Stop the turn at the exact expiry of a loaded reference. */
async function pollsExpiry(transitive: boolean)
{
  const expiresAt = await loadExpiringReference(transitive);
  const clock = vi.spyOn(Date, 'now');
  clock.mockReturnValue(expiresAt - 1);
  await poll();
  assert.equal(computer.calls.filter(targetInterrupt).length, 0);
  assert.equal(computer.grants.has(PollExample.Thread), true);
  clock.mockReturnValue(expiresAt);
  await Promise.all([poll(), poll()]);
  await poll();
  assert.equal(computer.calls.filter(targetInterrupt).length, 1);
  assert.equal(computer.grants.has(PollExample.Thread), false);
  const cold = { readStream: nats.store.readStream.bind(nats.store), clock: nats.store.clock };
  const before = [...computer.calls];
  const facts = await readChatFacts(cold, 'test', ContextExample.ChatId, ContextExample.TurnId);
  const memoryContextCheck = expect(facts.memoryContext);
  memoryContextCheck.toMatchObject({ status: ContextExample.Invalidated, reason: PollExample.Expired,
    executionAvailable: false });
  assert.equal(facts.memoryContext?.references.length, 2);
  assert.equal(facts.memoryContext?.events.size, 4);
  clock.mockReturnValue(expiresAt - 1000);
  const readChatFactsCheck = expect(await readChatFacts(cold, 'test', ContextExample.ChatId,
    ContextExample.TurnId));
  readChatFactsCheck.toEqual(facts);
  const callsCheck = expect(computer.calls);
  callsCheck.toEqual(before);
  const openingCheck = expect(opening);
  openingCheck.not.toHaveBeenCalled();
  let leaked = false;

  /** Look for an unintended replay of private text. */
  function inspect(raw: Buffer)
  {
    const message = raw.toString();
    if (message.includes('expired-private-canary'))
      leaked = true;
  }
  link.socket.on('message', inspect);
  computer.channel.notification({ method: 'item/agentMessage/delta',
    params: { threadId: PollExample.Thread, itemId: 'late', delta: 'expired-private-canary' } });
  link.socket.send(JSON.stringify({ type: SessionFrame.Resume, since: 0 }));
  await flush();
  assert.equal(leaked, false);
}
it.each([false, true])('polls expiry at its exact boundary, transitive=%s', pollsExpiry);

/** Withdraw private output after the loaded reference expires. */
async function completesBeforeExpiry(replace: boolean)
{
  const expiresAt = await loadExpiringReference(true);
  await completionBeforePoll(replace, false, expiresAt);
  const facts = await readChatFacts(nats.store, 'test', ContextExample.ChatId, ContextExample.TurnId);
  const memoryContextCheck = expect(facts.memoryContext);
  memoryContextCheck.toMatchObject({ status: ContextExample.Ended, executionAvailable: false });
  assert.equal(facts.memoryContext?.events.size, 4);
  assert.equal(computer.calls.filter(targetInterrupt).length, 0);
}
it.each([false, true])('expiry clears completed private output, replacement=%s', completesBeforeExpiry);

/** Keep a turn when only an unrelated fact has expired. */
async function unrelatedExpiryAndPin()
{
  const expiresAt = Date.now() + PollTiming.FactLifetimeMs;
  await writeFact('unloaded', [], ActorId.Alice, new Date(expiresAt).toISOString());
  const reference = await writeFact('pin', [], ActorId.Alice, null, true);
  await append(DeliveryExample.Conversation, ContextExample.Recorded, { ...prepared,
    action: ContextExample.Loaded, delivery: NativeTool.Recall, callDigest: 'a'.repeat(64),
    dispatchDigest: 'b'.repeat(64), byteCount: 10, additions: [reference],
    scopePositions: [{ scopeId, position: await nats.store.head(`scope-${scopeId}`) }] });
  const nowSpy = vi.spyOn(Date, 'now');
  nowSpy.mockReturnValue(expiresAt);
  await poll();
  await poll();
  assert.equal(computer.grants.has(PollExample.Thread), true);
  assert.equal(computer.calls.filter(targetInterrupt).length, 0);
  const facts = await readChatFacts(nats.store, 'test', ContextExample.ChatId, ContextExample.TurnId);
  assert.equal(facts.memoryContext?.events.size, 3);
  assert.equal(facts.memoryContext?.status, ContextExample.Loaded);
}
it('an unrelated expiry and a pin without expiry leave the turn running', unrelatedExpiryAndPin);

/** Check a late addition before discarding completed output. */
async function expiredAdditionBeforeCompletedWithdrawal(replace: boolean)
{
  const expiresAt = Date.now() + PollTiming.FactLifetimeMs;
  const addition = await writeFact('expiring', [], ActorId.Alice, new Date(expiresAt).toISOString());
  const position = await nats.store.head(`scope-${scopeId}`);
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(expiresAt);
  // Retain the saved load from a recall whose delivery was refused at expiry.
  await append(DeliveryExample.Conversation, ContextExample.Recorded, { ...prepared,
    action: ContextExample.Loaded, delivery: NativeTool.Recall, callDigest: 'a'.repeat(64),
    dispatchDigest: 'b'.repeat(64), byteCount: 50, additions: [addition],
    scopePositions: [{ scopeId, position }] });
  await poll();
  await poll();
  const before = await readChatFacts(nats.store, 'test', ContextExample.ChatId, ContextExample.TurnId);
  assert.equal(before.memoryContext?.status, ContextExample.Loaded);
  assert.equal(computer.calls.filter(targetInterrupt).length, 0);
  await completionBeforePoll(replace, true);
  await poll();
  const cold = { readStream: nats.store.readStream.bind(nats.store), clock: nats.store.clock };
  const facts = await readChatFacts(cold, 'test', ContextExample.ChatId, ContextExample.TurnId);
  const memoryContextCheck = expect(facts.memoryContext);
  memoryContextCheck.toMatchObject({ status: ContextExample.Ended, reason: ContextExample.Ended,
    references: [{ scopeId, memoryId: DeliveryExample.Fact, revision: 1 }, addition],
    executionAvailable: false });
  assert.equal(facts.memoryContext?.events.size, 4);
  const rows = await history(nats.store, DeliveryExample.Conversation, 'test');
  const saved = memoryContextRecordedEventSchema.parse(rows.at(-1)!.event);
  const dataCheck = expect(saved.data);
  dataCheck.toMatchObject({ action: ContextExample.Invalidated, reason: ContextExample.Changed });
}
it.each([false, true])(
  'a recall saved at expiry cannot block completed output clearance, replacement=%s',
  expiredAdditionBeforeCompletedWithdrawal);
