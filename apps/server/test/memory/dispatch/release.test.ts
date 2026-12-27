/** @file Withhold a reply or credential if a fact changes before it can be released. */

import assert from 'node:assert/strict';
import { expect, it, vi } from 'vitest';
import { decodeJwt } from 'jose';

import { invalidateMemoryContext } from '@opencrane/memory-turn-privacy/withdrawal';
import { history } from '@opencrane/event-store/event-history';
import { readChatFacts } from '@opencrane/conversations-history-summary';
import { memoryContextRecordedEventSchema } from '@opencrane/events-memory-context';
import { messageObjectSchema } from '@opencrane/protocol-json';

import { LoadedChange } from '../../support/memory/dispatch/memory-dispatch-changes.types.ts';
import { ActorId } from '../../conversations/examples.ts';
import { DeliveryExample } from '../delivery/examples.ts';
import { ContextExample } from '../context/examples.ts';
import { MemoryScope, MemoryStream, MemoryExample } from '../mcp/examples.ts';
import { DispatchExample } from '../../support/memory/dispatch/examples.ts';
import {
  setup, app, backendRequests, preparationRequests, scopeId, route, call, headers,
  useMemoryDispatch, signedRecall, recallCall, directRecall, savedContext,
  seedRecallFact, changeLoadedMemory, toolCall, toolHeaders, toolRoute,
  prepareExternalTool,
} from '../../support/memory/dispatch/installation.ts';
import { renewalBridge } from '../../support/memory/dispatch/renewal-bridge.ts';

useMemoryDispatch();

/** Hide private error details from an unsuccessful preparation. */
async function sanitisesMemoryPreparationError()
{
  await seedRecallFact();
  assert.equal((await directRecall('load')).statusCode, 200);
  const bridge = await renewalBridge();
  const read = setup.nats.store.readStream.bind(setup.nats.store);

  /** Simulate a failure to read private scope history. */
  async function* unavailableScope(...args: Parameters<typeof read>)
  {
    if (args[0] === `scope-${scopeId}`)
      throw new Error('Private canary in storage error');
    yield* read(...args);
  }
  const reads = vi.spyOn(setup.nats.store, 'readStream');
  reads.mockImplementation(unavailableScope);
  const issuance = vi.spyOn(setup.tokens, MemoryExample.Turn);
  try {
    const refused = { type: ContextExample.Acknowledged, sequence: 1,
      refused: 'memory_context_unavailable' };
    const exchangeCheck = expect(await bridge.exchange(1));
    exchangeCheck.toEqual(refused);
    const issuanceCheck = expect(issuance);
    issuanceCheck.not.toHaveBeenCalled();
  } finally {
    reads.mockRestore();
    issuance.mockRestore();
    await bridge.close();
  }
}
it('returns only the fixed refusal when memory preparation fails', sanitisesMemoryPreparationError);

/** Check that a corrected fact never reaches the caller or a renewed turn. */
async function correctionAfterLoadedAppend()
{
  await seedRecallFact();
  const initial = await directRecall('before-correction');
  assert.equal(initial.statusCode, 200, initial.body);
  const bridge = await renewalBridge();
  const exchangeCheck = expect(await bridge.exchange(1));
  exchangeCheck.toHaveProperty('token');
  const append = setup.nats.store.append.bind(setup.nats.store);
  let changed = false;

  /** Change the fact immediately after it was recorded as loaded. */
  async function correctAfterAppend(command: Parameters<typeof append>[0])
  {
    const saved = await append(command);
    const parsed = memoryContextRecordedEventSchema.safeParse(command.event);
    if (parsed.success && parsed.data.data.action === ContextExample.Loaded) {
      await changeLoadedMemory(LoadedChange.Correct);
      changed = true;
    }
    return saved;
  }
  const spy = vi.spyOn(setup.nats.store, 'append');
  spy.mockImplementation(correctAfterAppend);
  try {
    const response = await directRecall('correct-after-load');
    assert.equal(changed, true);
    assert.equal(response.statusCode, 403);
    const envelope = messageObjectSchema.parse(response.json());
    const jsonCheck = expect(envelope);
    jsonCheck.toEqual({ status: MemoryExample.Refused });
    const refused = { type: ContextExample.Acknowledged, sequence: 2,
      refused: 'memory_context_unavailable' };
    const exchangeCheck = expect(await bridge.exchange(2));
    exchangeCheck.toEqual(refused);
    const exchangeCheckAgain = expect(await bridge.exchange(2));
    exchangeCheckAgain.toEqual(refused);
    const decision = await setup.call();
    assert.equal(decision.status, 403);
    const textCheck = expect(decision.text);
    textCheck.toContain('memory_context_unavailable');
    assert.equal(setup.received(), 0);
  } finally {
    spy.mockRestore();
    await bridge.close();
  }
}
it('withholds recall corrected after its loaded append and refuses renewal and decision',
  correctionAfterLoadedAppend);

/** Verify that the token identifies a successful preparation. */
async function signedRecallHasPreparation()
{
  const preparationsBefore = preparationRequests;
  const executionsBefore = backendRequests;
  const token = await signedRecall(setup);
  assert.equal(preparationRequests, preparationsBefore + 1);
  assert.equal(backendRequests, executionsBefore);
  const claims = decodeJwt(token);
  const responseCheck = expect(claims['preparationId']);
  responseCheck.toEqual(expect.any(String));
  const responseCheckAgain = expect(claims['inputGeneration']);
  responseCheckAgain.toEqual(expect.any(String));
  const request = { method: 'POST' as const, url: route, payload: call,
    headers: { ...headers, 'x-memory-context': token } };
  const response = await app.inject(request);
  assert.equal(response.statusCode, 200, response.body);
}
it('prepares the direct recall fixture before signing its executable pass',
  signedRecallHasPreparation);

/** Deny further calls once a command has withdrawn the context. */
async function refusesRecordedInvalidation()
{
  await prepareExternalTool();
  await seedRecallFact();
  assert.equal((await directRecall('load')).statusCode, 200);
  const bridge = await renewalBridge();
  try {
    const exchangeCheck = expect(await bridge.exchange(1));
    exchangeCheck.toHaveProperty('token');
    const chat = await savedContext();
    assert.ok(chat.memoryContext);
    const entries = chat.memoryContext.events.values();
    const first = entries.next().value;
    assert.ok(first);
    const decoded = memoryContextRecordedEventSchema.parse(JSON.parse(first));
    const saved = decoded.data;
    const cause = await setup.append(`scope-${scopeId}`, DeliveryExample.Forgotten, {
      schemaVersion: 1, scopeId, scopeKind: MemoryScope.Person, ownerId: ActorId.Alice,
      memoryId: DispatchExample.PrivateFact, revision: 2, expectedRevision: 1 });
    const options = { silo: MemoryExample.Silo, store: setup.nats.store };
    const request = { conversationId: saved.conversationId, turnId: saved.turnId,
      threadId: saved.threadId, inputGeneration: saved.inputGeneration, causeId: cause.id };
    const invalidateMemoryContextCheck = expect(await invalidateMemoryContext(options, request));
    invalidateMemoryContextCheck.toMatchObject({ status: ContextExample.Invalidated });
    assert.equal((await setup.call()).status, 403);
    assert.equal((await setup.call(toolHeaders, toolCall, toolRoute)).status, 403);
    const refused = { type: ContextExample.Acknowledged, sequence: 2,
      refused: 'memory_context_unavailable' };
    const exchangeCheckAgain = expect(await bridge.exchange(2));
    exchangeCheckAgain.toEqual(refused);
    assert.equal(setup.received(), 0);
  } finally {
    await bridge.close();
  }
}
it('refuses model, tool and renewal after the command records invalidation',
  refusesRecordedInvalidation);

/** Withhold a reply after its loaded fact expires. */
async function factExpiresBeforeRecallRelease()
{
  const expiresAt = Date.now() + 60_000;
  await seedRecallFact(DispatchExample.PrivateFact, new Date(expiresAt).toISOString());
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(expiresAt - 1000);
  const append = setup.nats.store.append.bind(setup.nats.store);

  /** Move the clock after the load has been confirmed. */
  async function expireAfterLoad(command: Parameters<typeof append>[0])
  {
    const saved = await append(command);
    const parsed = memoryContextRecordedEventSchema.safeParse(command.event);
    if (parsed.success && parsed.data.data.action === ContextExample.Loaded)
      vi.setSystemTime(expiresAt);
    return saved;
  }
  const spy = vi.spyOn(setup.nats.store, 'append');
  spy.mockImplementation(expireAfterLoad);
  try {
    const response = await directRecall('expiry-release');
    assert.equal(response.statusCode, 403);
    const bodyCheck = expect(response.body);
    bodyCheck.not.toContain('Private canary');
    assert.equal((await savedContext()).memoryContext?.references.length, 1);
    assert.equal(setup.received(), 0);
  } finally {
    spy.mockRestore();
    vi.useRealTimers();
  }
}
it('withholds recalled bytes when the fact expires after loading but before release',
  factExpiresBeforeRecallRelease);

/** Compare the validation instant with the time saved for a refused load. */
async function recallCheckAndTimestampAgree()
{
  await seedRecallFact('earlier');
  assert.equal((await directRecall('earlier')).statusCode, 200);
  const expiresAt = Date.now() + 60_000;
  await seedRecallFact('expiring', new Date(expiresAt).toISOString());
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(expiresAt - 1);
  const body = recallCall('expiry-boundary');
  const token = await signedRecall(setup, {}, body);
  // Let validation see the last usable millisecond while a fresh Date sees expiry.
  vi.setSystemTime(expiresAt);
  const clock = vi.spyOn(Date, 'now');
  clock.mockReturnValue(expiresAt - 1);
  const append = setup.nats.store.append.bind(setup.nats.store);

  /** Expire the fact after its load event is written. */
  async function expireAfterAppend(command: Parameters<typeof append>[0])
  {
    const result = await append(command);
    const parsed = memoryContextRecordedEventSchema.safeParse(command.event);
    if (parsed.success && parsed.data.data.action === ContextExample.Loaded) {
      clock.mockReturnValue(expiresAt);
    }
    return result;
  }
  const spy = vi.spyOn(setup.nats.store, 'append');
  spy.mockImplementation(expireAfterAppend);
  try {
    const request = { method: 'POST' as const, url: route, payload: body,
      headers: { ...headers, 'x-memory-context': token } };
    const response = await app.inject(request);
    assert.equal(response.statusCode, 403);
    const bodyCheck = expect(response.body);
    bodyCheck.not.toContain('Private canary');
    const bodyCheckAgain = expect(response.body);
    bodyCheckAgain.not.toContain('recallProof');
    const rows = await history(setup.nats.store, MemoryStream.Conversation, MemoryExample.Silo);
    const saved = memoryContextRecordedEventSchema.parse(rows.at(-1)!.event);
    assert.equal(saved.data.action, ContextExample.Loaded);
    const references = expect(saved.data.additions);
    references.toContainEqual({ scopeId, memoryId: 'expiring', revision: 1 });
    assert.equal(saved.time, new Date(expiresAt - 1).toISOString());
    const options = { silo: MemoryExample.Silo, store: setup.nats.store };
    const input = { conversationId: MemoryExample.Conversation, turnId: MemoryExample.Turn,
      threadId: 'thread',
      inputGeneration: saved.data.inputGeneration };
    const invalidateMemoryContextCheck = expect(await invalidateMemoryContext(options, input));
    invalidateMemoryContextCheck.toMatchObject({ status: ContextExample.Invalidated });
    const cold = { readStream: setup.nats.store.readStream.bind(setup.nats.store),
      clock: setup.nats.store.clock };
    const facts = await readChatFacts(cold, MemoryExample.Silo, MemoryExample.Conversation,
      MemoryExample.Turn);
    const memoryContextCheck = expect(facts.memoryContext);
    memoryContextCheck.toMatchObject({ status: ContextExample.Invalidated, reason: MemoryExample.Expired,
      executionAvailable: false, recallCalls: 2 });
    assert.equal(facts.memoryContext?.references.length, 2);
    assert.equal(facts.memoryContext?.events.size, 4);
  } finally {
    spy.mockRestore();
    clock.mockRestore();
    vi.useRealTimers();
  }
}
it('uses the recall validation time for a load whose delivery is refused at expiry',
  recallCheckAndTimestampAgree);
