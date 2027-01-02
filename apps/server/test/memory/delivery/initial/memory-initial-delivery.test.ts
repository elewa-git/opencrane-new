/** @file Check a turn’s identity, private keys and loading evidence before any release. */

import '../../../support/memory/delivery/observation/process.ts';
import '../../../support/memory/delivery/initial/mocks.ts';
import assert from 'node:assert/strict';
import { z } from 'zod';
import { expect, it, vi } from 'vitest';

import { createEventStore } from '@opencrane/event-store/jetstream';
import { MemberAccessRefused } from '@opencrane/people-access/member-authority';
import { history } from '@opencrane/event-store/event-history';
import { memoryAdmission } from '@opencrane/conversations-sessions-context/memory-admission';
import { prepareInitialMemory } from '@opencrane/memory-initial-delivery/delivery';

import {
  canary, claims, evidence, scopeId,
} from '../../../support/memory/delivery/initial-delivery-example.ts';
import { ActorId, AccessRole } from '../../../conversations/examples.ts';
import { DeliveryExample } from '../examples.ts';
import { ContextExample } from '../../context/examples.ts';
import { NativeTool } from '../../tools/native-examples.ts';
import { correction, removal } from '../../withdrawal/examples.ts';
import { InitialExample } from '../../../support/memory/delivery/initial/examples.ts';
import {
  setup, options, keys, useInitialMemory, fact, prepare, state, change,
} from '../../../support/memory/delivery/initial/installation.ts';

useInitialMemory();

/** Refuse a missing or publicly readable private directory before writing events. */
async function noPrivateKeys(kind: string)
{
  const before = await setup.nats.store.head();
  if (kind === InitialExample.Missing) {
    delete options.keyDirectory;
    vi.stubEnv('MEMORY_KEY_DIRECTORY', '');
  } else {
    keys.makeDirectoryPublic();
  }
  const rejection = expect(prepare());
  await rejection.rejects.toThrow(InitialExample.ContextUnavailable);
  assert.equal(await setup.nats.store.head(), before);
}
it.each([InitialExample.Missing, 'public'])('refuses %s Memory keys', noPrivateKeys);

/** Reject a request whose identity differs from the turn that was admitted. */
async function mismatch(patch: Partial<typeof claims>)
{
  const joined = await setup.append('member-bob', 'member.joined', {
    memberId: ActorId.Bob, email: 'bob@example.test', displayName: 'Bob', role: AccessRole.Member,
  });
  await setup.auth.handler.handle(joined, setup.db);
  const rejection = expect(prepareInitialMemory(options, { ...claims, ...patch }));
  await rejection.rejects
    .toThrow(InitialExample.ContextUnavailable);
  assert.equal(await state(), undefined);
}
it.each([{ silo: 'foreign' }, { requester: ActorId.Bob }, { assistant: 'other' }, { computer: 'other' },
  { generation: 2 }, { conversation: 'other' }, { turn: 'other' }, { thread: 'other' }])(
  'refuses substituted turn identity: %j', mismatch);

/** Retain evidence of a load without releasing private text during replay. */
async function recordsBeforeRelease()
{
  await fact();
  const pending = await prepare();
  const stateCheck = expect(await state());
  stateCheck.toMatchObject({ status: ContextExample.Prepared, references: [] });
  const receipt = await pending.load();
  const receiptCheck = expect(receipt);
  receiptCheck.toEqual({ status: ContextExample.Loaded, dispatch: 'disabled' });
  const stateCheckAgain = expect(await state());
  stateCheckAgain.toMatchObject({ status: ContextExample.Loaded, initialLoaded: true,
    references: [{ scopeId, memoryId: DeliveryExample.Fact, revision: 1 }], executionAvailable: false });
  const cold = await createEventStore(setup.nats.connection);
  const stateResult = expect(await state(cold));
  stateResult.toEqual(await state());
  const rows = await history(cold, InitialExample.Conversation, 'test');
  const stringifyCheck = expect(JSON.stringify(rows));
  stringifyCheck.not.toContain(canary);
  const rejection = expect(pending.load());
  await rejection.rejects.toThrow(InitialExample.ContextUnavailable);
  const rejectionAgain = expect(prepare());
  await rejectionAgain.rejects.toThrow(InitialExample.ContextUnavailable);
  assert.equal(memoryAdmission.state, 'disabled');
}
it('records references once, returns no text and cold replay grants nothing', recordsBeforeRelease);

/** Check record and byte limits with empty, short and multibyte facts. */
async function limits(count: number, text: string)
{
  for (let index = 0; index < count; index++) {
    await fact(`fact-${index}`, text);
  }
  const pending = await prepare();
  await pending.load();
  const saved = await state();
  const initialBytesResult = expect(saved?.initialBytes);
  initialBytesResult.toBeLessThanOrEqual(16384);
  const lengthResult = expect(saved?.references.length);
  lengthResult.toBeLessThanOrEqual(32);
  assert.equal(saved?.hasOmissions, count > 32 || text.length > 1000);
  if (count === 0)
    {
      const referencesResult = expect(saved?.references);
      referencesResult.toEqual([]);
    }
  if (count === 33)
    assert.equal(saved?.references.length, 32);
}
it.each([[0, ''], [33, 'short'], [5, '界'.repeat(1300)]] as const)(
  'records bounded initial selection (%i facts)', limits);

/** Close a conversation just as a prepared or loaded event is written. */
async function closure(action: string)
{
  const append = options.store.append.bind(options.store);

  /** Terminate access at the requested stage of delivery. */
  async function closeDuring(command: Parameters<typeof append>[0])
  {
    const result = await append(command);
    const actionType = z.string();
    const input = z.object({ data: z.object({ action: actionType.optional() }) });
    const data = input.parse(command.event).data;
    if (data.action === action) {
      await setup.append('participation-conversation', 'conversation.closed',
          { conversationId: 'conversation', closedBy: ActorId.Alice });
    }
    return result;
  }
  const appendSpy = vi.spyOn(options.store, 'append');
  appendSpy.mockImplementation(closeDuring);

  /** Perform the selected delivery step under the simulated failure. */
  async function attempt()
  {
    const pending = await prepare();
    await pending.load();
  }
  const rejection = expect(attempt());
  await rejection.rejects.toThrow(InitialExample.ContextUnavailable);
  assert.equal((await state())?.executionAvailable, false);
}
it.each([ContextExample.Prepared, ContextExample.Loaded])('refuses closure during the %s append', closure);

/** Reconcile a missing acknowledgement without releasing text twice. */
async function lostAppend(action: string, saved: boolean)
{
  await fact();
  const append = options.store.append.bind(options.store);

  /** Drop the reply before or after saving the selected context event. */
  async function lose(command: Parameters<typeof append>[0])
  {
    const actionType = z.string();
    const input = z.object({ data: z.object({ action: actionType.optional() }) });
    const data = input.parse(command.event).data;
    if (data.action !== action)
      return append(command);
    if (saved)
      await append(command);
    throw new Error('Private upstream error must not escape');
  }
  const appendSpy = vi.spyOn(options.store, 'append');
  appendSpy.mockImplementation(lose);
  let pending: Awaited<ReturnType<typeof prepare>> | undefined;

  /** Perform the selected delivery step under the simulated failure. */
  async function attempt()
  {
    pending = await prepare();
    await pending.load();
  }
  const rejection = expect(attempt());
  await rejection.rejects.toThrow(InitialExample.ContextUnavailable);
  if (pending) {
    const receive = vi.fn<(block: string) => void>();
    const rejection = expect(pending.consume(receive));
    await rejection.rejects.toThrow(InitialExample.ContextUnavailable);
    const receiveCheck = expect(receive);
    receiveCheck.not.toHaveBeenCalled();
  }
  if (saved)
    assert.equal((await state())?.status, action);
  if (saved && action === ContextExample.Loaded) {
    const responseCheck = expect((await state())?.references);
    responseCheck.toEqual([{ scopeId, memoryId: DeliveryExample.Fact, revision: 1 }]);
  }
}
it.each([[ContextExample.Prepared, false], [ContextExample.Prepared, true], [ContextExample.Loaded,
  false], [ContextExample.Loaded, true]] as const)(
  'returns no text after an uncertain %s append (saved=%s)', lostAppend);

/** Refuse to load an input whose saved facts have changed. */
async function changedBeforeLoad(kind: string)
{
  await fact();
  const pending = await prepare();
  await change(kind);
  if (kind === DeliveryExample.Removed) {
    const rejection = expect(pending.load());
    await rejection.rejects.toThrow(MemberAccessRefused);
  } else {
    const rejection = expect(pending.load());
    await rejection.rejects.toThrow(InitialExample.ContextUnavailable);
  }
  assert.equal((await state())?.initialLoaded, false);
}
it.each([correction, removal, DeliveryExample.Removed])('refuses %s facts before loading',
  changedBeforeLoad);

/** Reject a key directory made public after preparation. */
async function keysChangeBeforeLoad()
{
  const pending = await prepare();
  keys.makeDirectoryPublic();
  const rejection = expect(pending.load());
  await rejection.rejects.toThrow(InitialExample.ContextUnavailable);
  assert.equal((await state())?.initialLoaded, false);
}
it('refuses keys made public between commands', keysChangeBeforeLoad);

/** Keep a turn without Memory from acquiring private inputs. */
async function memoryFree()
{
  await setup.append('computer-assistant', 'computer.turn_started', { assistantId: NativeTool.Assistant,
    computerId: 'computer', conversationId: 'conversation', turnId: 'free', threadId: 'free-thread',
    requesterId: ActorId.Alice, task: 'chat_turn', executionMode: NativeTool.MemoryFree });
  const free = { ...claims, turn: 'free', thread: 'free-thread' };
  const rejection = expect(prepareInitialMemory(options, free));
  await rejection.rejects
    .toThrow(InitialExample.ContextUnavailable);
}
it('does not upgrade a memory-free turn', memoryFree);

/** Ignore a caller’s claim that its keys passed qualification. */
async function fabricatedReadiness(publicDirectory: boolean)
{
  if (publicDirectory)
    keys.makeDirectoryPublic();
  // Model a JavaScript client that still supplies the old third argument.
  const legacyCall: (proof: typeof evidence) => ReturnType<typeof prepareInitialMemory> =
    prepareInitialMemory.bind(undefined, options, claims);
  const rejection = expect(legacyCall(evidence));
  await rejection.rejects.toThrow(InitialExample.ContextUnavailable);
  assert.equal(await state(), undefined);
}
it.each([false, true])('refuses caller PASS objects with a public directory set to %s',
  fabricatedReadiness);

/** Accept keys protected by the packaged private directory. */
async function acceptsPackageKeys()
{
  const pending = await prepareInitialMemory(options, claims);
  const loadResult = expect(pending.load());
  await loadResult.resolves.toEqual({ status: ContextExample.Loaded, dispatch: 'disabled' });
  assert.equal((await state())?.initialLoaded, true);
}
it('accepts the private keys prepared by the package', acceptsPackageKeys);

/** Detect a replacement private directory before decrypting any facts. */
async function changedKeyDirectoryBeforeLoad()
{
  const pending = await prepare();
  keys.replaceDirectory();
  const rejection = expect(pending.load());
  await rejection.rejects.toThrow(InitialExample.ContextUnavailable);
  assert.equal((await state())?.initialLoaded, false);
}
it('refuses a key directory replacement between preparation and loading', changedKeyDirectoryBeforeLoad);
