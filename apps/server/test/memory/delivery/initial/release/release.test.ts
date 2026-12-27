/** @file Withhold initial input when access or facts change during release. */

import '../../../../support/memory/delivery/observation/process.ts';
import '../../../../support/memory/delivery/initial/mocks.ts';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { expect, it, vi } from 'vitest';

import { turnMemoryPreview } from '@opencrane/memory-initial-delivery/preview';
import { MemberAccessRefused } from '@opencrane/people-access/member-authority';

import {
  canary, releaseChanges, scopeId,
} from '../../../../support/memory/delivery/initial-delivery-example.ts';
import { ActorId, SharedEvent } from '../../../../conversations/examples.ts';
import { DeliveryExample } from '../../examples.ts';
import { NativeTool } from '../../../tools/native-examples.ts';
import { correction, removal } from '../../../withdrawal/examples.ts';
import { InitialExample, InitialTiming } from '../../../../support/memory/delivery/initial/examples.ts';
import {
  setup, options, keys, useInitialMemory, fact, prepare, change, keyOrAccessChange,
} from '../../../../support/memory/delivery/initial/installation.ts';

useInitialMemory();

/** Withhold an already loaded block if the caller loses the right to consume it. */
async function refusesRelease(kind: string, during: boolean)
{
  await fact(DeliveryExample.Fact, canary, new Date(Date.now() + InitialTiming.FactLifetimeMs).toISOString());
  const pending = await prepare();
  await pending.load();
  const receive = vi.fn<(block: string) => void>();
  if (during) {
    let changed = false;

    /** Apply the competing operation at the last permitted instant. */
    async function interrupt()
    {
      if (changed) {
        return;
      }
      changed = true;
      await keyOrAccessChange(kind);
    }
    keys.observe(interrupt);
  } else {
    await keyOrAccessChange(kind);
  }
  const refusal = kind === DeliveryExample.Removed ? MemberAccessRefused : InitialExample.ContextUnavailable;
  const rejection = expect(pending.consume(receive));
  await rejection.rejects.toThrow(refusal);
  const rejectionAgain = expect(pending.consume(receive));
  await rejectionAgain.rejects.toThrow();
  const receiveCheck = expect(receive);
  receiveCheck.not.toHaveBeenCalled();
}
for (const during of [false, true]) {

  /** Exercise the refusal at the selected stage of release. */
  async function refuses(kind: string)
  {
    await refusesRelease(kind, during);
  }
  it.each(releaseChanges)(`refuses %s after load (during release=${String(during)})`, refuses);
}

/** Avoid sending the same private block twice when the first outcome is unclear. */
async function uncertainConsumer(outcome: string)
{
  await fact();
  const pending = await prepare();
  await pending.load();
  const reply = Promise.withResolvers<void>();

  /** Simulate the selected response from the Computer receiving private text. */
  async function consumeBlock()
  {
    await reply.promise;
    if (outcome === InitialExample.Membership) {
      throw new MemberAccessRefused(canary);
    }
    if (outcome === InitialExample.Error) {
      throw new Error(canary);
    }
  }
  const receive = vi.fn(consumeBlock);
  const first = pending.consume(receive);
  const rejection = expect(pending.consume(receive));
  await rejection.rejects.toThrow(InitialExample.ContextUnavailable);
  reply.resolve();
  if (outcome !== InitialExample.Lost) {
    const rejection = expect(first);
    await rejection.rejects.toThrow(InitialExample.ContextUnavailable);
  } else {
    const firstResult = expect(first);
    await firstResult.resolves.toBeUndefined();
  }
  const rejectionAgain = expect(pending.consume(receive));
  await rejectionAgain.rejects.toThrow(InitialExample.ContextUnavailable);
  const receiveCalls = expect(receive);
  receiveCalls.toHaveBeenCalledTimes(1);
}
it.each([InitialExample.Lost, InitialExample.Error,
  InitialExample.Membership])('never resends concurrent or lost consumer replies (%s)', uncertainConsumer);

/** Recheck a late change before releasing the exact prepared block. */
async function finalAwaitChange(kind: string)
{
  await fact(DeliveryExample.Fact, canary, new Date(Date.now() + InitialTiming.FactLifetimeMs).toISOString());
  const pending = await prepare();
  await pending.load();
  let observed = false;

  /** Record which operation has reached the last key check. */
  function observe()
  {
    observed = true;
    return Promise.resolve();
  }
  keys.observe(observe);
  const head = options.store.head.bind(options.store);
  let changed = false;

  /** Apply the competing operation at the last permitted instant. */
  async function interrupt(...args: Parameters<typeof head>)
  {
    // Interrupt the position read after the final key check.
    if (observed && !changed && args[0] === undefined) {
      changed = true;
      await keyOrAccessChange(kind);
    }
    return head(...args);
  }
  const headSpy = vi.spyOn(options.store, 'head');
  headSpy.mockImplementation(interrupt);
  const receive = vi.fn<(block: string) => void>();
  if (kind === DeliveryExample.Unrelated) {
    const consumeResult = expect(pending.consume(receive));
    await consumeResult.resolves.toBeUndefined();
    const receiveCalls = expect(receive);
    receiveCalls.toHaveBeenCalledTimes(1);
  } else {
    const rejection = expect(pending.consume(receive));
    await rejection.rejects.toThrow();
    const receiveCheck = expect(receive);
    receiveCheck.not.toHaveBeenCalled();
  }
  assert.equal(changed, true);
}
it.each([correction, removal, InitialExample.Expired, DeliveryExample.Removed, InitialExample.Closed,
  DeliveryExample.Replacement, DeliveryExample.Unrelated])(
  'checks %s saved during the final await before consumption', finalAwaitChange);

/** Prefer the saved membership refusal over a dependency error. */
async function removalAndOutage()
{
  const pending = await prepare();
  await pending.load();
  await change(DeliveryExample.Removed);
  keys.makeDirectoryPublic();
  const receive = vi.fn<(block: string) => void>();
  const rejection = expect(pending.consume(receive));
  await rejection.rejects.toThrow(MemberAccessRefused);
  const receiveCheck = expect(receive);
  receiveCheck.not.toHaveBeenCalled();
}
it('preserves saved removal ahead of failed release dependencies', removalAndOutage);

/** Continue delivery when only an unrelated conversation changes. */
async function sustainedUnrelatedActivity(conversationId: string)
{
  await fact();
  const pending = await prepare();
  await pending.load();
  let writes = 0;

  /** Append an event that cannot alter this turn’s permissions. */
  async function unrelated()
  {
    for (let index = 0; index < 3; index++) {
      writes += 1;
      await setup.append(`conversation-${conversationId}`, SharedEvent.TurnStarted, {
        assistantId: NativeTool.Assistant, conversationId, turnId: `unrelated-${writes}` });
    }
  }
  // Keep saving real events on every validation pass until consumption finishes.
  keys.observe(unrelated);
  const receive = vi.fn<(block: string) => void>();
  const consumeResult = expect(pending.consume(receive));
  await consumeResult.resolves.toBeUndefined();
  const writesResult = expect(writes);
  writesResult.toBeGreaterThanOrEqual(3);
  const receiveCalls = expect(receive);
  receiveCalls.toHaveBeenCalledTimes(1);
  const responseCheck = expect(receive.mock.calls[0]?.[0]);
  responseCheck.toContain(canary);
  const rejection = expect(pending.consume(receive));
  await rejection.rejects.toThrow(InitialExample.ContextUnavailable);
  const receiveCallsAgain = expect(receive);
  receiveCallsAgain.toHaveBeenCalledTimes(1);
}
it.each(['other', 'conversation'])(
  'delivers once during sustained unrelated activity in %s', sustainedUnrelatedActivity);

/** Retain the original selected block while a retry is still safe. */
async function retryBeforeRelease()
{
  await fact();
  const params = { conversationId: 'conversation', turnId: 'turn' };
  const selected = await turnMemoryPreview(options, ActorId.Alice, params);
  const pending = await prepare();
  await pending.load();
  let unavailable = true;

  /** Interrupt an operation before delivery has begun. */
  function temporaryOutage()
  {
    if (unavailable) {
      throw new Error('Temporary key check failure');
    }
    return Promise.resolve();
  }
  keys.observe(temporaryOutage);
  const receive = vi.fn<(block: string) => void>();
  const rejection = expect(pending.consume(receive));
  await rejection.rejects.toThrow(InitialExample.ContextUnavailable);
  const receiveCheck = expect(receive);
  receiveCheck.not.toHaveBeenCalled();
  unavailable = false;
  await fact('later', 'Do not select this on retry');
  const consumeResult = expect(pending.consume(receive));
  await consumeResult.resolves.toBeUndefined();
  const receiveCalls = expect(receive);
  receiveCalls.toHaveBeenCalledExactlyOnceWith(selected.block);
  const rejectionAgain = expect(pending.consume(receive));
  await rejectionAgain.rejects.toThrow(InitialExample.ContextUnavailable);
  const receiveCallsAgain = expect(receive);
  receiveCallsAgain.toHaveBeenCalledTimes(1);
}
it('retains the exact block for a checked retry before release begins', retryBeforeRelease);

/** Change a relevant stream at the final read before release. */
async function lateStreamReadChange(kind: string)
{
  await fact(DeliveryExample.Fact, canary, new Date(Date.now() + InitialTiming.FactLifetimeMs).toISOString());
  const pending = await prepare();
  await pending.load();
  let observed = false;

  /** Append an event that cannot alter this turn’s permissions. */
  async function unrelated()
  {
    observed = true;
    await setup.append('conversation-other', SharedEvent.TurnStarted, {
      assistantId: 'other', conversationId: 'other', turnId: randomUUID() });
  }
  keys.observe(unrelated);
  const head = options.store.head.bind(options.store);
  let readingTails = false;

  /** Identify the last read of the relevant stream. */
  async function capture(...args: Parameters<typeof head>)
  {
    const position = await head(...args);
    if (observed && args[0] === undefined) {
      readingTails = true;
    }
    return position;
  }
  const headSpy = vi.spyOn(options.store, 'head');
  headSpy.mockImplementation(capture);
  let subject = `scope-${scopeId}`;
  if (kind === DeliveryExample.Removed) {
    subject = InitialExample.Member;
  } else if (kind === InitialExample.Closed || kind === DeliveryExample.Unrelated) {
    subject = InitialExample.Conversation;
  } else if (kind === DeliveryExample.Replacement) {
    subject = 'computer-assistant';
  }
  const readStream = options.store.readStream.bind(options.store);
  let changed = false;

  /** Apply the competing operation at the last permitted instant. */
  async function* interrupt(...args: Parameters<typeof readStream>)
  {
    // Save the change after the global position read, before this stream returns its events.
    if (readingTails && !changed && args[0] === subject) {
      const responseResult = expect(args[1]);
      responseResult.toBeGreaterThan(1);
      changed = true;
      await keyOrAccessChange(kind);
    }
    yield* readStream(...args);
  }
  const readStreamSpy = vi.spyOn(options.store, 'readStream');
  readStreamSpy.mockImplementation(interrupt);
  const receive = vi.fn<(block: string) => void>();
  if (kind === DeliveryExample.Unrelated) {
    const consumeResult = expect(pending.consume(receive));
    await consumeResult.resolves.toBeUndefined();
    const receiveCalls = expect(receive);
    receiveCalls.toHaveBeenCalledTimes(1);
    const responseCheck = expect(receive.mock.calls[0]?.[0]);
    responseCheck.toContain(canary);
    const rejection = expect(pending.consume(receive));
    await rejection.rejects.toThrow(InitialExample.ContextUnavailable);
    const receiveCallsAgain = expect(receive);
    receiveCallsAgain.toHaveBeenCalledTimes(1);
  } else {
    const refusal = kind === DeliveryExample.Removed ? MemberAccessRefused : InitialExample.ContextUnavailable;
    const rejection = expect(pending.consume(receive));
    await rejection.rejects.toThrow(refusal);
    const rejectionAgain = expect(pending.consume(receive));
    await rejectionAgain.rejects.toThrow(refusal);
    const receiveCheck = expect(receive);
    receiveCheck.not.toHaveBeenCalled();
  }
  assert.equal(changed, true);
}
it.each([DeliveryExample.Removed, correction, removal, InitialExample.Closed, DeliveryExample.Replacement,
  InitialExample.Withdrawn, InitialExample.Expired, DeliveryExample.Unrelated])(
  'checks %s during the final relevant stream read', lateStreamReadChange);
