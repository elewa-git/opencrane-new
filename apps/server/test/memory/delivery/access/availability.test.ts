/** @file Distinguish missing evidence from a confirmed change of access. */

import '../../../support/memory/delivery/observation/process.ts';
import '../../../support/memory/delivery/observation/socket.ts';
import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
import { WebSocket } from 'ws';
import { expect, it, vi } from 'vitest';

import { memoryContextRecordedEventSchema } from '@opencrane/events-memory-context';
import { memberAuthorisation } from '@opencrane/authz/members';
import { readChatFacts } from '@opencrane/conversations-history-summary';
import { invalidateMemoryContext } from '@opencrane/memory-turn-privacy/withdrawal';

import { ActorId, AccessRole } from '../../../conversations/examples.ts';
import { DeliveryExample } from '../examples.ts';
import { ContextExample } from '../../context/examples.ts';
import { NativeTool } from '../../tools/native-examples.ts';
import { PollExample, PollTiming } from '../../../support/memory/delivery/polling/examples.ts';
import {
  nats, computer, link, iam, scopeId, prepared, flush, append, writeFact, useDelivery,
} from '../../../support/memory/delivery/polling/installation.ts';
import {
  poll, targetInterrupt, loadExpiringReference, loseAccess, accessReceipt,
  accessEvidence,
} from '../../../support/memory/delivery/polling/turns.ts';

useDelivery();

const permissionResults = [
  PollExample.Lag, PollExample.Outage, PollExample.Mixed, PollExample.Denial,
] as const;

/** Distinguish an unavailable permission check from a confirmed denial. */
async function accessUnavailable(mode: typeof permissionResults[number])
{
  const auth = memberAuthorisation(iam);
  await loseAccess(DeliveryExample.Read);
  if (mode === PollExample.Lag) {
    const appliedSpy = vi.spyOn(auth, 'applied');
    appliedSpy.mockResolvedValue(false);
  }
  if (mode === PollExample.Outage || mode === PollExample.Mixed) {
    const unavailableUse = vi.spyOn(auth, 'use');
    unavailableUse.mockResolvedValue({ allowed: false, status: DeliveryExample.Unavailable,
      error: new Error('private-iam-canary') });
  }
  if (mode === PollExample.Mixed) {
    const useSpy = vi.spyOn(auth, 'use');
    useSpy.mockResolvedValueOnce({ allowed: false, status: PollExample.Current });
  }
  if (mode === PollExample.Denial) {
    const useSpy = vi.spyOn(auth, 'use');
    useSpy.mockResolvedValue({ allowed: false, status: PollExample.Current });
  }
  const result = await accessReceipt();
  if (mode === PollExample.Denial || mode === PollExample.Mixed) {
    assert.equal(result.status, ContextExample.Invalidated);
    return;
  }
  const resultCheck = expect(result);
  resultCheck.toEqual({ status: DeliveryExample.Unavailable });
  await poll();
  const facts = await readChatFacts(nats.store, 'test', ContextExample.ChatId, ContextExample.TurnId);
  assert.equal(facts.memoryContext?.events.size, 2);
  assert.equal(computer.calls.filter(targetInterrupt).length, 0);
  const appliedSpy = vi.spyOn(auth, 'applied');
  appliedSpy.mockResolvedValue(true);
  const useSpy = vi.spyOn(auth, 'use');
  useSpy.mockResolvedValue({ allowed: true, status: PollExample.Current });
  await poll();
  await accessEvidence();
}
it.each(permissionResults)(
  'distinguishes permission %s before recording access loss', accessUnavailable);

/** Keep the reader while permission receipts are still catching up. */
async function receiptLagWithoutAccessLoss()
{
  const auth = memberAuthorisation(iam);
  const appliedSpy = vi.spyOn(auth, 'applied');
  appliedSpy.mockResolvedValue(false);
  const accessReceiptCheck = expect(await accessReceipt());
  accessReceiptCheck.toEqual({ status: DeliveryExample.Unavailable });
  await poll();
  const facts = await readChatFacts(nats.store, 'test', ContextExample.ChatId, ContextExample.TurnId);
  assert.equal(facts.memoryContext?.events.size, 2);
  assert.equal(computer.calls.filter(targetInterrupt).length, 0);
  assert.equal(link.socket.readyState, WebSocket.OPEN);
  appliedSpy.mockResolvedValue(true);
  const accessReceiptCheckAgain = expect(await accessReceipt());
  accessReceiptCheckAgain.toEqual({ status: PollExample.Unchanged });
}
it('keeps memory and its reader when only permission receipts are delayed',
  receiptLagWithoutAccessLoss);

/** Delay permission evidence before the time-limited access check. */
async function delayedAccessPreparation(source: typeof PollExample.Receipts | typeof PollExample.History)
{
  if (source === PollExample.Receipts) {

    /** Delay a permission receipt without changing its answer. */
    async function slowReceipt()
    {
      await delay(PollTiming.PastAccessDeadlineMs);
      return true;
    }
    const appliedSpy = vi.spyOn(memberAuthorisation(iam), 'applied');
    appliedSpy.mockImplementationOnce(slowReceipt);
  } else {
    const read = nats.store.readStream.bind(nats.store);
    let delayed = false;

    /** Delay history replay and preserve the saved events. */
    async function* slowHistory(...args: Parameters<typeof read>)
    {
      if (!delayed && args[0] === DeliveryExample.Conversation) {
        delayed = true;
        await delay(PollTiming.PastAccessDeadlineMs);
      }
      yield* read(...args);
    }
    const readStreamSpy = vi.spyOn(nats.store, 'readStream');
    readStreamSpy.mockImplementation(slowHistory);
  }
  await loseAccess(DeliveryExample.Read);
  assert.equal((await accessReceipt()).status, ContextExample.Invalidated);
}
it.each([PollExample.Receipts, PollExample.History] as const)(
  'finishes delayed %s before starting the access deadline', delayedAccessPreparation);

/** Recheck changed permissions on a subsequent poll. */
async function losesAccessDuringCheck()
{

  /** Withdraw a grant while its use is being checked. */
  async function revoke()
  {
    await loseAccess(DeliveryExample.Read);
    return { allowed: true, status: PollExample.Current };
  }
  const useSpy = vi.spyOn(memberAuthorisation(iam), 'use');
  useSpy.mockImplementationOnce(revoke);
  const accessReceiptCheck = expect(await accessReceipt());
  accessReceiptCheck.toEqual({ status: DeliveryExample.Unavailable });
  await poll();
  await accessEvidence();
}
it('refuses access that moves during checking and confirms loss on the next poll',
  losesAccessDuringCheck);

/** Preserve completed output after an unrelated member loses access. */
async function unchangedCompletedAccess()
{
  computer.finish(PollExample.Thread);
  await flush();
  await link.settled();
  await loseAccess(DeliveryExample.Read, AccessRole.Member, ActorId.Bob);
  await append('assistant-assistant', 'assistant.settings_changed',
    { assistantId: NativeTool.Assistant, changedFields: ['persona'], changedBy: ActorId.Alice });
  await poll();
  await poll();
  const facts = await readChatFacts(nats.store, 'test', ContextExample.ChatId, ContextExample.TurnId);
  assert.equal(facts.memoryContext?.status, ContextExample.Ended);
  assert.equal(facts.memoryContext?.events.size, 2);
  assert.equal(computer.calls.filter(targetInterrupt).length, 0);
  assert.equal(link.socket.readyState, WebSocket.OPEN);
}
it('leaves completed memory and the reader alone after unrelated access changes',
  unchangedCompletedAccess);

/** Reconcile a simultaneous change while recording access loss. */
async function accessAppendRace(kind: typeof PollExample.Lost | typeof NativeTool.Recall | typeof PollExample.Expiry)
{
  await loseAccess(DeliveryExample.Read);
  const appendSaved = nats.store.append.bind(nats.store);
  let attempts = 0;
  let expiresAt: number | undefined;
  if (kind === PollExample.Expiry)
    expiresAt = await loadExpiringReference();

  /** Save the competing event just before the original conditional append. */
  async function race(command: Parameters<typeof appendSaved>[0])
  {
    const parsed = memoryContextRecordedEventSchema.safeParse(command.event);
    if (!parsed.success || parsed.data.data.reason !== PollExample.AccessChanged)
      return appendSaved(command);
    attempts++;
    if (attempts === 1 && kind === NativeTool.Recall) {
      const reference = await writeFact('later');
      await append(DeliveryExample.Conversation, ContextExample.Recorded, { ...prepared,
        action: ContextExample.Loaded, delivery: NativeTool.Recall, callDigest: 'a'.repeat(64),
        dispatchDigest: 'b'.repeat(64), byteCount: 10, additions: [reference],
        scopePositions: [{ scopeId, position: await nats.store.head(`scope-${scopeId}`) }] });
    }
    if (attempts === 1 && kind === PollExample.Expiry) {
      const nowSpy = vi.spyOn(Date, 'now');
      nowSpy.mockReturnValue(expiresAt!);
      const request = { conversationId: ContextExample.ChatId, turnId: ContextExample.TurnId,
        threadId: PollExample.Thread,
        inputGeneration: prepared.inputGeneration };
      await invalidateMemoryContext({ silo: 'test', store: nats.store }, request);
    }
    const result = await appendSaved(command);
    if (kind === PollExample.Lost)
      throw new Error('private-append-canary');
    return result;
  }
  const appendSpy = vi.spyOn(nats.store, 'append');
  appendSpy.mockImplementation(race);
  await Promise.all([poll(), poll()]);
  await poll();
  await poll();
  if (kind !== PollExample.Expiry)
    await accessEvidence();
  const facts = await readChatFacts(nats.store, 'test', ContextExample.ChatId, ContextExample.TurnId);
  assert.equal(facts.memoryContext?.events.size, kind === PollExample.Lost ? 3 : 4);
  if (kind === PollExample.Expiry)
    assert.equal(facts.memoryContext?.reason, PollExample.Expired);
  if (kind === NativeTool.Recall)
    assert.equal(facts.memoryContext?.references.length, 2);
  assert.equal(computer.calls.filter(targetInterrupt).length, 1);
  assert.equal(attempts, kind === NativeTool.Recall ? 2 : 1);
}
it.each([PollExample.Lost, NativeTool.Recall, PollExample.Expiry] as const)(
  'converges after an access withdrawal races with %s', accessAppendRace);
