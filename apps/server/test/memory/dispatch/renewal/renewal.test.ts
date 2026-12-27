/** @file Challenge active turn renewal after loading Memory and restarting services. */

import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
import { expect, it, vi } from 'vitest';

import { createEventStore } from '@opencrane/event-store/jetstream';
import { memoryHistory } from '@opencrane/memory/access-history';
import { readChatFacts } from '@opencrane/conversations-history-summary';

import {
  loadedChanges, LoadedChange,
} from '../../../support/memory/dispatch/memory-dispatch-changes.types.ts';
import { DeliveryExample } from '../../delivery/examples.ts';
import { ContextExample } from '../../context/examples.ts';
import { MemoryExample } from '../../mcp/examples.ts';
import { DispatchExample } from '../../../support/memory/dispatch/examples.ts';
import {
  setup, scopeId, useMemoryDispatch, directRecall, savedContext, seedRecallFact,
  changeLoadedMemory,
} from '../../../support/memory/dispatch/installation.ts';
import { renewalBridge } from '../../../support/memory/dispatch/renewal-bridge.ts';

useMemoryDispatch();

/** Reject renewal after a loaded fact or grant changes. */
async function refusesMemoryRenewal(change: LoadedChange)
{
  await seedRecallFact();
  assert.equal((await directRecall('load')).statusCode, 200);
  const bridge = await renewalBridge();
  const issuance = vi.spyOn(setup.tokens, MemoryExample.Turn);
  try {
    const exchangeCheck = expect(await bridge.exchange(1));
    exchangeCheck.toHaveProperty('token');
    await changeLoadedMemory(change);
    issuance.mockClear();
    const refused = { type: ContextExample.Acknowledged, sequence: 2,
      refused: 'memory_context_unavailable' };
    const exchangeCheckAgain = expect(await bridge.exchange(2));
    exchangeCheckAgain.toEqual(refused);
    const issuanceCheck = expect(issuance);
    issuanceCheck.not.toHaveBeenCalled();
    const repeated = expect(await bridge.exchange(2));
    repeated.toEqual(refused);
    const facts = await savedContext();
    assert.equal(facts.memoryContext?.status, ContextExample.Loaded);
    assert.equal(facts.turnEnded, false);
    assert.equal(setup.received(), 0);
    assert.equal(setup.actor.state.reservations.length, 0);
  } finally {
    issuance.mockRestore();
    await bridge.close();
  }
}
it.each(loadedChanges)('refuses turn renewal after loaded memory %s', refusesMemoryRenewal);

/** Recheck the loaded references before releasing a signed token. */
async function refusesMemoryDuringSigning(change: LoadedChange)
{
  await seedRecallFact();
  assert.equal((await directRecall('load')).statusCode, 200);
  const bridge = await renewalBridge();
  const issue = setup.tokens.turn.bind(setup.tokens);

  /** Insert a change after the signing request starts. */
  async function changeDuringSigning(input: Parameters<typeof issue>[0])
  {
    const result = await issue(input);
    await changeLoadedMemory(change);
    return result;
  }
  const issuance = vi.spyOn(setup.tokens, MemoryExample.Turn);
  issuance.mockImplementationOnce(changeDuringSigning);
  try {
    const refused = { type: ContextExample.Acknowledged, sequence: 1,
      refused: 'memory_context_unavailable' };
    const exchangeCheck = expect(await bridge.exchange(1));
    exchangeCheck.toEqual(refused);
    const issued = expect(issuance);
    issued.toHaveBeenCalledOnce();
  } finally {
    issuance.mockRestore();
    await bridge.close();
  }
}
it.each([LoadedChange.Correct, LoadedChange.Forget, LoadedChange.AssistantRead,
  LoadedChange.MemberMcp] as const)(
  'refuses turn renewal when %s arrives during signing', refusesMemoryDuringSigning);

/** Renew a valid turn without sending the initial input again. */
async function allowsMemoryRenewal(loaded: boolean)
{
  let savedPosition = 0;
  if (loaded) {
    await seedRecallFact();
    assert.equal((await directRecall('load')).statusCode, 200);
    const subject = `scope-${scopeId}`;
    savedPosition = await setup.nats.store.head(subject);
    // Renew a turn whose gateway has already checked the saved Memory history.
    await memoryHistory(setup.nats.store, subject, MemoryExample.Silo, performance.now() + 10_000);
    await changeLoadedMemory(LoadedChange.Forget, DeliveryExample.Unloaded);
  } else {
    await changeLoadedMemory(LoadedChange.AssistantRead);
  }
  const bridge = await renewalBridge();
  const read = setup.nats.store.readStream.bind(setup.nats.store);
  let scopeReads = 0;
  const starts: number[] = [];

  /** Observe which saved scope positions renewal checks. */
  async function* countScopes(...args: Parameters<typeof read>)
  {
    if (args[0].startsWith('scope-')) {
      scopeReads += 1;
      starts.push(args[1] ?? 1);
      if (args[1] === 1)
        await delay(2100);
    }
    yield* read(...args);
  }
  const issue = setup.tokens.turn.bind(setup.tokens);

  /** Change an unloaded fact while the token is being signed. */
  async function unrelatedDuringSigning(input: Parameters<typeof issue>[0])
  {
    const result = await issue(input);
    if (loaded)
      await changeLoadedMemory(LoadedChange.Forget, 'unloaded-during-signing');
    return result;
  }
  const issuance = vi.spyOn(setup.tokens, MemoryExample.Turn);
  issuance.mockImplementation(unrelatedDuringSigning);
  const reads = vi.spyOn(setup.nats.store, 'readStream');
  reads.mockImplementation(countScopes);
  try {
    for (const sequence of [1, 2]) {
      const position = await setup.nats.store.head(`scope-${scopeId}`);
      starts.length = 0;
      const reply = await bridge.exchange(sequence);
      const replyCheck = expect(reply);
      replyCheck.toHaveProperty('token');
      const replyCheckAgain = expect(reply);
      replyCheckAgain.not.toHaveProperty(MemoryExample.Refused);
      const withoutField = expect(reply);
      withoutField.not.toHaveProperty('initialInput');
      if (loaded) {
        const startsCheck = expect(starts);
        startsCheck.toEqual([savedPosition + 1, position + 1]);
        savedPosition = position;
      }
    }
    if (!loaded)
      assert.equal(scopeReads, 0);
  } finally {
    issuance.mockRestore();
    reads.mockRestore();
    await bridge.close();
  }
}
it.each([true, false])('allows turn renewal with loaded memory %s', allowsMemoryRenewal);

/** Leave initial delivery inputs out of a renewed turn. */
async function renewsWithoutInitialDeliveryInputs()
{
  const bridge = await renewalBridge();
  try {
    const before = await savedContext();
    for (const sequence of [1, 1, 2]) {
      const reply = await bridge.exchange(sequence);
      const replyCheck = expect(reply);
      replyCheck.toHaveProperty('token');
      const replyCheckAgain = expect(reply);
      replyCheckAgain.not.toHaveProperty(MemoryExample.Refused);
      const withoutField = expect(reply);
      withoutField.not.toHaveProperty('initialInput');
    }
    const after = await savedContext();
    const memoryContextCheck = expect(after.memoryContext);
    memoryContextCheck.toEqual(before.memoryContext);
    assert.equal(after.turnEnded, false);
  } finally {
    await bridge.close();
  }
}
it('renews an already started turn without initial delivery inputs or new memory evidence',
  renewsWithoutInitialDeliveryInputs);

/** Challenge the lifetime of a loaded fact at the final release. */
async function checksRenewalExpiry(offset: number)
{
  const expires = Date.now() + 60_000;
  await seedRecallFact(DispatchExample.PrivateFact, new Date(expires).toISOString());
  assert.equal((await directRecall('load')).statusCode, 200);
  const bridge = await renewalBridge();
  const issue = setup.tokens.turn.bind(setup.tokens);
  const clock = vi.spyOn(Date, 'now');

  /** Move the clock just before the signature is returned. */
  async function advanceDuringSigning(input: Parameters<typeof issue>[0])
  {
    const result = await issue(input);
    clock.mockReturnValue(expires + offset);
    return result;
  }
  const issuance = vi.spyOn(setup.tokens, MemoryExample.Turn);
  issuance.mockImplementationOnce(advanceDuringSigning);
  try {
    const reply = await bridge.exchange(1);
    if (offset === -1) {
      const replyCheck = expect(reply);
      replyCheck.toHaveProperty('token');
    } else {
      const refused = { type: ContextExample.Acknowledged, sequence: 1,
        refused: 'memory_context_unavailable' };
      const replyCheck = expect(reply);
      replyCheck.toEqual(refused);
    }
  } finally {
    clock.mockRestore();
    issuance.mockRestore();
    await bridge.close();
  }
}
it.each([-1, 0])('checks turn renewal expiry at release, offset %s ms', checksRenewalExpiry);

/** Restore lost dependency information from the event store on restart. */
async function refusesColdRenewal()
{
  await seedRecallFact('dependency');
  const dependency = { scopeId, memoryId: 'dependency', revision: 1 };
  await seedRecallFact('a-derived', null, [dependency]);
  assert.equal((await directRecall('load', 1)).statusCode, 200);
  await changeLoadedMemory(LoadedChange.Forget, 'dependency');
  const coldStore = await createEventStore(setup.nats.connection);
  const issuance = vi.spyOn(setup.tokens, MemoryExample.Turn);
  const facts = await readChatFacts(coldStore, MemoryExample.Silo, MemoryExample.Conversation,
    MemoryExample.Turn);
  assert.equal(facts.memoryContext?.executionAvailable, false);
  const issuanceCheck = expect(issuance);
  issuanceCheck.not.toHaveBeenCalled();
  const bridge = await renewalBridge(coldStore);
  try {
    const refused = { type: ContextExample.Acknowledged, sequence: 1,
      refused: 'memory_context_unavailable' };
    const exchangeCheck = expect(await bridge.exchange(1));
    exchangeCheck.toEqual(refused);
    const issuanceCheck = expect(issuance);
    issuanceCheck.not.toHaveBeenCalled();
    assert.equal(setup.received(), 0);
    assert.equal(setup.actor.state.reservations.length, 0);
  } finally {
    issuance.mockRestore();
    await bridge.close();
  }
}
it('refuses turn renewal after cold replay with a forgotten dependency', refusesColdRenewal);

/** Require fresh permission if another fact loads during signing. */
async function refusesNewRecallDuringRenewal()
{
  const bridge = await renewalBridge();
  await seedRecallFact();
  const issue = setup.tokens.turn.bind(setup.tokens);

  /** Issue a second recall before releasing the signed turn. */
  async function recallDuringSigning(input: Parameters<typeof issue>[0])
  {
    const result = await issue(input);
    assert.equal((await directRecall('during-signing')).statusCode, 200);
    return result;
  }
  const issuance = vi.spyOn(setup.tokens, MemoryExample.Turn);
  issuance.mockImplementationOnce(recallDuringSigning);
  try {
    const refused = { type: ContextExample.Acknowledged, sequence: 1,
      refused: 'memory_context_unavailable' };
    const exchangeCheck = expect(await bridge.exchange(1));
    exchangeCheck.toEqual(refused);
  } finally {
    issuance.mockRestore();
    await bridge.close();
  }
}
it('refuses turn renewal when a recall adds references during signing',
  refusesNewRecallDuringRenewal);

/** Refuse to renew a loaded turn without a permissions binding. */
async function refusesMissingRenewalBinding()
{
  await seedRecallFact();
  assert.equal((await directRecall('load')).statusCode, 200);
  const bridge = await renewalBridge(setup.nats.store, false);
  const issuance = vi.spyOn(setup.tokens, MemoryExample.Turn);
  try {
    const refused = { type: ContextExample.Acknowledged, sequence: 1,
      refused: 'memory_context_unavailable' };
    const exchangeCheck = expect(await bridge.exchange(1));
    exchangeCheck.toEqual(refused);
    const issuanceCheck = expect(issuance);
    issuanceCheck.not.toHaveBeenCalled();
  } finally {
    issuance.mockRestore();
    await bridge.close();
  }
}
it('refuses turn renewal with loaded references but no permissions binding',
  refusesMissingRenewalBinding);
