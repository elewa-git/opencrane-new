/** @file Check that a native correction reaches the right revision and releases only current replies. */

import assert from 'node:assert/strict';
import { chmodSync } from 'node:fs';
import { expect, it, vi } from 'vitest';
import { z } from 'zod';
import { Client } from 'pg';
import { setTimeout as delay } from 'node:timers/promises';

import { losslessJson } from '@opencrane/events-json';
import { memoryCorrectedEventSchema } from '@opencrane/events-memory-records';
import { memoryContextRecordedEventSchema } from '@opencrane/events-memory-context';
import { prepareLoadedMemory } from '@opencrane/models-decisions-memory/loaded';
import { readToolPolicy } from '@opencrane/tools-review/choices';
import { authorityFence } from '@opencrane/authz-checks/authority';
import { envelope } from '@opencrane/event-store/model-event';
import { history } from '@opencrane/event-store/event-history';
import { memoryScopeId } from '@opencrane/projections-memory-key-custody';
import type { Db } from '@opencrane/projections/db';
import { readChatFacts } from '@opencrane/conversations-history-summary';
import { correctTool } from '@opencrane/events-memory-catalogue';
import { readAgentChange } from '@opencrane/memory-changes/agent-change-receipt';
import { commandReference } from '@opencrane/memory-command-recovery/command-history';

import { subscribePrivateOutput } from '../../../src/chat/live/private-output.ts';
import { memoryClock, startMemoryFixture } from '../../support/memory/timing/memory-clock.ts';
import {
  recallBackend, scopeId, threadId,
} from '../../support/memory/delivery/recall-backend.ts';
import { ActorId, SharedEvent, WorkStatus, MessageField } from '../../conversations/examples.ts';
import { NativeTool } from '../tools/native-examples.ts';
import { ContextExample } from '../context/examples.ts';
import { DeliveryExample } from './examples.ts';

/** Record calls without replacing the network implementation. */
function createMockOptions()
{
  return { spy: true };
}
const mockOptions = vi.hoisted(createMockOptions);
vi.mock('node:net', mockOptions);

/** Keep the original file API available to tests that inspect key changes. */
async function filesystem()
{
  const original = await vi.importActual<typeof import('node:fs')>('node:fs');
  return { ...original };
}
vi.mock('node:fs', filesystem);

/** Preserve process behaviour while checking that a tool did not launch a new process. */
async function processes()
{
  const original = await vi.importActual<typeof import('node:child_process')>('node:child_process');
  return { ...original };
}
vi.mock('node:child_process', processes);

const text = 'My walking destination is the summer garden.';
const contentShape = { recallProof: z.string() };
const contentSchema = z.object(contentShape);
const resultShape = { structuredContent: contentSchema };
const resultSchema = z.object(resultShape);
const responseShape = { result: resultSchema };
const responseSchema = z.object(responseShape);
type Backend = Awaited<ReturnType<typeof recallBackend>>;
type NativeReply = Awaited<ReturnType<Backend['native']['call']>>;

/** Load the target and two dependencies before asking for a correction. */
async function correctionFixture()
{
  const test = await recallBackend(true);
  await test.write('weather', 'The garden is sheltered.');
  await test.write('route', 'The garden path is short.');
  await test.setup.runner.run(test.projection);
  await startMemoryFixture(test.start);
  const query = { scopeId, query: 'garden' };
  const response = await test.native.recall(threadId, query);
  const parsed = responseSchema.parse(response);
  const recallProof = parsed.result.structuredContent.recallProof;
  const dependsOn = [{ scopeId, memoryId: 'route', revision: 1 },
    { scopeId, memoryId: 'weather', revision: 1 }];
  const args = { scopeId, commandId: 'native-correct', memoryId: 'garden', expectedRevision: 1,
    text, kind: DeliveryExample.Fact, pinned: false, expiresAt: null, dependsOn, recallProof };
  return { ...test, args };
}

/** Include the captured requests when a reply precedes its saved event. */
function correctionReplyBeforeSave(test: Backend, response: NativeReply): never
{
  const cause = { response, paths: test.wire.paths, replies: test.wire.results };
  throw new Error('Correct finished before saving the correction', { cause });
}

/** Count saved corrections independently of the response returned to the assistant. */
async function corrections(test: Backend)
{
  const rows = await history(test.setup.nats.store, `scope-${scopeId}`, 'test');

  /** Match a saved correction for this scope. */
  function isCorrection(row: typeof rows[number])
  {
    return row.event.type === DeliveryExample.Corrected;
  }
  return rows.filter(isCorrection);
}

/** Replace the loaded revision and check that the old read proof no longer works. */
async function correctsLoadedTarget(expired = false)
{
  const test = await correctionFixture();
  const other = await test.admit('other-chat', 'returned-native-2');
  await startMemoryFixture(other.start);
  const response = await acknowledgedCorrection(test, expired);
  const rows = await corrections(test);
  assert.equal(rows.length, 1);
  if (expired) {
    const message = 'The tool did not confirm a result. It may have received the request. '
      + 'OpenCrane will not send it again.';
    const expected = { jsonrpc: '2.0', id: 1,
      result: { isError: true, content: [{ type: MessageField.Text, text: message }] } };
    const responseCheck = expect(response);
    responseCheck.toEqual(expected);
    const stringifyCheck = expect(JSON.stringify(response));
    stringifyCheck.not.toContain(text);
    return;
  }
  const saved = memoryCorrectedEventSchema.parse(rows[0]!.event);
  const receipt = { operation: NativeTool.Correct, outcome: DeliveryExample.Accepted, changeId: saved.id,
    memoryId: 'garden', revision: 2, scopeId, audience: { kind: NativeTool.Person, ownerId: ActorId.Alice },
    acceptedAt: saved.time, contentStatus: DeliveryExample.Current, cleanupStatus: DeliveryExample.Pending };
  const expected = { jsonrpc: '2.0', id: 1, result: { content: [], structuredContent: receipt } };
  const responseCheck = expect(response);
  responseCheck.toEqual(expected);
  const expectedData = { dependsOn: test.args.dependsOn, expectedRevision: 1, ownerId: ActorId.Alice };
  const dataCheck = expect(saved.data);
  dataCheck.toMatchObject(expectedData);
  const stringifyCheck = expect(JSON.stringify(rows));
  stringifyCheck.not.toContain(text);
  const claims = { silo: 'test', requester: ActorId.Alice, assistant: NativeTool.Assistant,
    computer: 'computer',
    generation: 1, conversation: ContextExample.ChatId, turn: test.turnId, thread: threadId };
  const conversation = await history(test.setup.nats.store, DeliveryExample.Conversation, 'test');
  const loaded = await prepareLoadedMemory(test.setup.nats.store, test.setup.binding, claims,
    conversation, performance.now() + 10_000);
  const authority = await authorityFence(test.setup.nats.store, performance.now(), []);
  await assert.rejects(loaded.confirm(authority));
  const ownScope = { scopeId };
  const stale = await test.native.recall(threadId, ownScope);
  const staleCheck = expect(stale);
  staleCheck.not.toHaveProperty('result.structuredContent');
  await test.setup.runner.run(test.projection);
  const freshQuery = { scopeId, query: 'summer' };
  const found = await test.native.recall('returned-native-2', freshQuery);
  const stringifyCheckAgain = expect(JSON.stringify(found));
  stringifyCheckAgain.toContain(text);
  stringifyCheckAgain.toContain('"revision":2');
}

/** Control when the acknowledgement reaches the caller. */
async function acknowledgedCorrection(test: Awaited<ReturnType<typeof correctionFixture>>,
  expired: boolean)
{
  // Keep preparation tied to the saved event, even when the host is busy.
  const clock = memoryClock();
  const append = test.setup.nats.store.append.bind(test.setup.nats.store);
  const saved = Promise.withResolvers<number>();
  const release = Promise.withResolvers<void>();
  const acknowledged = Promise.withResolvers<void>();
  async function observeAcknowledgement(command: Parameters<typeof append>[0])
  {
    const result = await append(command);
    if (memoryCorrectedEventSchema.safeParse(command.event).success) {
      assert.equal(result.status, WorkStatus.Appended);
      saved.resolve(command.deadline!);
      await release.promise;
      acknowledged.resolve();
    }
    return result;
  }
  const appendSpy = vi.spyOn(test.setup.nats.store, 'append');
  appendSpy.mockImplementation(observeAcknowledgement);
  const pending = test.native.call(threadId, NativeTool.Correct, test.args);
  const finishedBeforeSave = correctionReplyBeforeSave.bind(undefined, test);
  try {
    const deadline = await Promise.race([saved.promise, pending.then(finishedBeforeSave)]);
    assert.equal((await corrections(test)).length, 1);
    if (expired) {
      // Use real elapsed time to hold the saved reply past the original deadline.
      clock.resume();
      await delay(Math.max(0, deadline - performance.now()) + 50);
      assert.ok(performance.now() > deadline);
    }
  } finally {
    release.resolve();
  }
  await acknowledged.promise;
  return pending;
}

/** Return a receipt while the caller is still current. */
async function acceptsAcknowledgedCorrection()
{
  await correctsLoadedTarget();
}
it('corrects the loaded target, keeps other references and refuses the old loaded turn',
  acceptsAcknowledgedCorrection, 120_000);

/** Withhold a result that arrived after the allowed deadline. */
async function refusesLateAcknowledgement()
{
  await correctsLoadedTarget(true);
}
it('refuses a saved Correct acknowledgement after the real deadline',
  refusesLateAcknowledgement, 120_000);

/** Recover a saved correction without issuing the write twice. */
async function lostCorrectionReply(expired: boolean)
{
  const test = await correctionFixture();
  const clock = memoryClock();
  const savedReply = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  const append = test.setup.nats.store.append.bind(test.setup.nats.store);
  let attempts = 0;
  async function loseReply(command: Parameters<typeof append>[0])
  {
    const saved = await append(command);
    if (memoryCorrectedEventSchema.safeParse(command.event).success) {
      attempts += 1;
      assert.equal(saved.status, WorkStatus.Appended);
      savedReply.resolve();
      await release.promise;
      return { status: DeliveryExample.Unavailable, cause: new Error('Reply lost') };
    }
    return saved;
  }
  const appendSpy = vi.spyOn(test.setup.nats.store, 'append');
  appendSpy.mockImplementation(loseReply);
  const pending = test.native.call(threadId, NativeTool.Correct, test.args);

  /** Fail if a tool responds before the test observes its save. */
  function endedBeforeSave(): never
  {
    throw new Error('Correct ended before saving its event');
  }
  try {
    await Promise.race([savedReply.promise, pending.then(endedBeforeSave)]);
    assert.equal((await corrections(test)).length, 1);
    if (expired) {
      clock.advance(2001);
    }
  } finally {
    release.resolve();
  }
  const response = await pending;
  if (expired) {
    const message = 'The tool did not confirm a result. It may have received the request. '
      + 'OpenCrane will not send it again.';
    const expected = { jsonrpc: '2.0', id: 1,
      result: { isError: true, content: [{ type: MessageField.Text, text: message }] } };
    const responseCheck = expect(response);
    responseCheck.toEqual(expected);
  } else {
    const expectedResponse = { result: { structuredContent: { outcome: DeliveryExample.Unconfirmed } } };
    const responseCheck = expect(response);
    responseCheck.toMatchObject(expectedResponse);
  }
  const rows = await corrections(test);
  const saved = memoryCorrectedEventSchema.parse(rows[0]!.event);
  const scope = { scopeId, scopeKind: NativeTool.Person, ownerId: ActorId.Alice };
  const status = await readAgentChange(test.memory, ActorId.Alice, scope, test.args.commandId);
  const expectedStatus = { operation: NativeTool.Correct, outcome: DeliveryExample.Accepted,
    changeId: saved.id,
    memoryId: 'garden', revision: 2, scopeId, audience: { kind: NativeTool.Person, ownerId: ActorId.Alice },
    acceptedAt: saved.time, contentStatus: DeliveryExample.Current, cleanupStatus: DeliveryExample.Pending };
  const statusCheck = expect(status);
  statusCheck.toEqual(expectedStatus);
  const repeated = await readAgentChange(test.memory, ActorId.Alice, scope, test.args.commandId);
  const repeatedCheck = expect(repeated);
  repeatedCheck.toEqual(status);
  assert.equal(attempts, 1);
  assert.equal((await corrections(test)).length, 1);
  const stringifyCheck = expect(JSON.stringify(status));
  stringifyCheck.not.toContain(text);
}
it.each([false, true])('recovers the exact Correct receipt after a lost reply (expired=%s)',
  lostCorrectionReply, 120_000);

const refusals = [NativeTool.Revision, DeliveryExample.Omitted, DeliveryExample.Foreign,
  DeliveryExample.Target, DeliveryExample.OldTarget, DeliveryExample.WrongCollection,
  DeliveryExample.Review, NativeTool.Ask, NativeTool.Blocked, DeliveryExample.KeyReadiness,
    DeliveryExample.Caller, DeliveryExample.Generation, DeliveryExample.Thread,
  DeliveryExample.ForgedCaller, DeliveryExample.ForgedThread] as const;

/** Reject a correction when the proof, access or bound caller is no longer current. */
async function refusesCorrection(reason: typeof refusals[number])
{
  const test = await correctionFixture();
  const args = test.args;
  if (reason === NativeTool.Revision) {
    args.expectedRevision = 2;
  }
  if (reason === DeliveryExample.Omitted) {
    args.dependsOn.pop();
  }
  if (reason === DeliveryExample.Foreign) {
    args.dependsOn[0]!.scopeId = memoryScopeId('test', NativeTool.Person, ActorId.Bob);
  }
  if (reason === DeliveryExample.Target || reason === DeliveryExample.OldTarget) {
    const revision = reason === DeliveryExample.Target ? 1 : 2;
    const target = { scopeId, memoryId: 'garden', revision };
    args.dependsOn.push(target);
  }
  if (reason === DeliveryExample.WrongCollection) {
    args.scopeId = memoryScopeId('test', NativeTool.Person, ActorId.Bob);
  }
  if (reason === DeliveryExample.KeyReadiness) {
    chmodSync(test.memory.keyDirectory, 0o755);
  }
  if (reason === DeliveryExample.Caller) {
    test.native.callers.remove(test.turnId);
  }
  if (reason === DeliveryExample.Generation) {
    const data = { assistantId: NativeTool.Assistant, computerId: 'computer',
      generation: 2, podUid: DeliveryExample.Replacement };
    await test.setup.append('computer-assistant', SharedEvent.ComputerReady, data);
  }
  if (reason === NativeTool.Ask || reason === NativeTool.Blocked) {
    const definition = JSON.stringify(correctTool);
    const data = { serverId: DeliveryExample.Server, connectionId: 'server', toolName: NativeTool.Correct,
      toolRevision: losslessJson(definition).digest, mode: reason, setBy: ActorId.Alice };
    await test.setup.append(DeliveryExample.Catalogue, 'mcp.tool_mode_set', data);
  }
  if (reason === DeliveryExample.Review) {
    const policy = await readToolPolicy(test.setup.nats.store, 'test', DeliveryExample.Server);
    const data = { serverId: DeliveryExample.Server, catalogueDigest: policy.catalogue!.schemaDigest,
      connectionId: 'server', accountMode: NativeTool.NoAccount, policyRevision: policy.policyRevision,
      reviewedBy: ActorId.Alice, tools: [] };
    await test.setup.append(DeliveryExample.Catalogue, 'mcp.server_reviewed', data);
  }
  let thread = threadId;
  if (reason === DeliveryExample.Thread) {
    thread = 'returned-native-2';
    const other = await test.admit('other-chat', thread);
    await startMemoryFixture(other.start);
  }
  const identity: { caller?: string; threadId?: string } = {};
  if (reason === DeliveryExample.ForgedCaller) {
    identity.caller = 'forged';
  }
  if (reason === DeliveryExample.ForgedThread) {
    identity.threadId = 'forged';
  }
  const options = { callId: reason, identity };
  const response = await test.native.call(thread, NativeTool.Correct, args, options);
  await expectNoCorrection(test, response);
}
it.each(refusals)('refuses native Correct for %s', refusesCorrection, 120_000);

type Withdrawal = typeof withdrawals[number];

/** Stop another turn without invalidating the selected caller. */
async function saveUnrelatedStop(test: Backend)
{
  const data = { conversationId: ContextExample.ChatId, turnId: DeliveryExample.OtherTurn,
    requestedBy: ActorId.Alice };
  const event = envelope('test', DeliveryExample.Conversation, 'agent.turn_stop_requested', data);
  const saved = { ...event, source: 'opencrane-server' };
  // Save the event before releasing the lock; projection work must not hold the test's lock.
  await test.setup.nats.seed([saved]);
}

/** Change the selected turn or permission while the original call is waiting. */
async function saveWithdrawal(test: Backend, change: Withdrawal)
{
  if (change === DeliveryExample.Unrelated) {
    await saveUnrelatedStop(test);
  }
  if (change === DeliveryExample.Stop) {
    const data = { conversationId: ContextExample.ChatId, turnId: test.turnId, requestedBy: ActorId.Alice };
    await test.setup.append(DeliveryExample.Conversation, 'agent.turn_stop_requested', data);
  }
  if (change === DeliveryExample.Replacement) {
    const data = { assistantId: NativeTool.Assistant, computerId: 'computer',
      generation: 2, podUid: DeliveryExample.Replacement };
    await test.setup.append('computer-assistant', SharedEvent.ComputerReady, data);
  }
  if (change === DeliveryExample.Closure) {
    const data = { conversationId: ContextExample.ChatId, closedBy: ActorId.Alice };
    await test.setup.append(DeliveryExample.Conversation, 'conversation.closed', data);
  }
  if (change === DeliveryExample.Removal) {
    const data = { memberId: ActorId.Alice, removedBy: ActorId.Alice };
    await test.setup.append('member-alice', 'member.removed', data);
  }
  if (change === DeliveryExample.KeyReadiness) {
    chmodSync(test.memory.keyDirectory, 0o755);
  }
  // Keep local withdrawal delayed so the saved change must refuse the write.
  assert.equal(test.native.callers.permits(test.turnId, test.turnId, threadId), true);
}

/** Require a refusal and verify no correction was saved. */
async function expectNoCorrection(test: Backend, response: NativeReply)
{
  assert.equal((await corrections(test)).length, 0);
  const responseCheck = expect(response);
  responseCheck.not.toHaveProperty('result.structuredContent');
  const stringifyCheck = expect(JSON.stringify(response));
  stringifyCheck.not.toContain(text);
}

/** Distinguish an unrelated change from withdrawal of the current caller. */
async function checkWithdrawal(test: Backend, change: Withdrawal, response: NativeReply)
{
  if (change === DeliveryExample.Unrelated) {
    assert.equal((await corrections(test)).length, 1);
    const expected = { result: { structuredContent: { outcome: DeliveryExample.Accepted, revision: 2 } } };
    const responseCheck = expect(response);
    responseCheck.toMatchObject(expected);
  } else {
    await expectNoCorrection(test, response);
  }
}

const withdrawals = [DeliveryExample.Stop, DeliveryExample.Closure, DeliveryExample.Replacement,
  DeliveryExample.Removal, DeliveryExample.KeyReadiness, DeliveryExample.Unrelated] as const;

/** Change access while the database lock is held by another connection. */
async function withdrawsDuringLock(change: Withdrawal)
{
  const test = await correctionFixture();
  // Keep lock waiting from spending the deadline before the saved change is checked.
  memoryClock();
  const reference = commandReference('test', scopeId, ActorId.Alice, test.args.commandId,
    DeliveryExample.Agent);
  const lockName = `memory-command:${reference}`;
  const databaseLockName = `opencrane:projection:${lockName}`;
  const clientOptions = { connectionString: test.setup.databaseUrl };
  const client = new Client(clientOptions);
  await client.connect();
  const attempted = Promise.withResolvers<void>();
  const lock = test.memory.db.lock!.bind(test.memory.db);

  /** Observe when a write acquires the command lock. */
  async function trackedLock<Result>(name: string, work: (db: Db) => Promise<Result>,
    options?: Parameters<NonNullable<Db['lock']>>[2])
  {
    const pending = lock(name, work, options);
    if (name === lockName) {
      attempted.resolve();
    }
    return pending;
  }
  const lockSpy = vi.spyOn(test.memory.db, 'lock');
  lockSpy.mockImplementation(trackedLock);
  let pending: Promise<NativeReply> | undefined;

  /** Reject a reply that did not wait for the command lock. */
  function finishedBeforeLock()
  {
    throw new Error('Correct finished before trying the PostgreSQL lock');
  }
  try {
    await client.query('SELECT pg_advisory_lock(hashtextextended($1, 0))', [databaseLockName]);
    pending = test.native.call(threadId, NativeTool.Correct, test.args);
    await Promise.race([attempted.promise, pending.then(finishedBeforeLock)]);
    await saveWithdrawal(test, change);
    await client.query('SELECT pg_advisory_unlock(hashtextextended($1, 0))', [databaseLockName]);
    await checkWithdrawal(test, change, await pending);
  } finally {
    await client.query('SELECT pg_advisory_unlock_all()');
    await client.end();
    await pending;
    lockSpy.mockRestore();
  }
}
it.each(withdrawals)('checks saved %s after waiting for the real database lock',
  withdrawsDuringLock, 120_000);

/** Change access immediately before the event would be saved. */
async function withdrawsAtAppend(change: Withdrawal)
{
  const test = await correctionFixture();
  // Reach the final append callback before the test clock can spend the deadline.
  memoryClock();
  const store = test.setup.nats.store;
  const append = store.append.bind(store);
  let changed = false;
  async function withdraw(command: Parameters<typeof append>[0])
  {
    if (memoryCorrectedEventSchema.safeParse(command.event).success) {
      changed = true;
      await saveWithdrawal(test, change);
    }
    return append(command);
  }
  const appendSpy = vi.spyOn(store, 'append');
  appendSpy.mockImplementation(withdraw);
  const response = await test.native.call(threadId, NativeTool.Correct, test.args);
  assert.equal(changed, true);
  await checkWithdrawal(test, change, response);
}
it.each(withdrawals)('checks saved %s inside the final append callback',
  withdrawsAtAppend, 120_000);

const releaseChanges = [...withdrawals, DeliveryExample.Deadline] as const;

/** Recheck access before releasing the result of a saved change. */
async function withdrawsAfterSave(change: typeof releaseChanges[number])
{
  const test = await correctionFixture();
  // Keep each saved change within the receipt deadline unless this case advances time.
  const clock = memoryClock();
  const store = test.setup.nats.store;
  const append = store.append.bind(store);
  const saved = Promise.withResolvers<number>();
  const acknowledge = Promise.withResolvers<void>();

  /** Let the update finish before releasing its acknowledgement. */
  async function delayAcknowledgement(command: Parameters<typeof append>[0])
  {
    const result = await append(command);
    if (memoryCorrectedEventSchema.safeParse(command.event).success) {
      assert.equal(result.status, WorkStatus.Appended);
      saved.resolve(command.deadline!);
      await acknowledge.promise;
    }
    return result;
  }
  const appendSpy = vi.spyOn(store, 'append');
  appendSpy.mockImplementation(delayAcknowledgement);
  const pending = test.native.call(threadId, NativeTool.Correct, test.args);
  const finishedBeforeSave = correctionReplyBeforeSave.bind(undefined, test);
  try {
    const deadline = await Promise.race([saved.promise, pending.then(finishedBeforeSave)]);
    assert.equal((await corrections(test)).length, 1);
    if (change === DeliveryExample.Deadline) {
      clock.advance(deadline - performance.now() + 1);
      assert.ok(performance.now() > deadline);
    } else {
      await saveWithdrawal(test, change);
    }
    acknowledge.resolve();
    const response = await pending;
    assert.equal((await corrections(test)).length, 1);
    if (change === DeliveryExample.Unrelated) {
      const expected = { result: { structuredContent: { outcome: DeliveryExample.Accepted, revision: 2 } } };
      const responseCheck = expect(response);
      responseCheck.toMatchObject(expected);
    } else {
      const message = 'The tool did not confirm a result. It may have received the request. '
        + 'OpenCrane will not send it again.';
      const expected = { jsonrpc: '2.0', id: 1,
        result: { isError: true, content: [{ type: MessageField.Text, text: message }] } };
      const responseCheck = expect(response);
      responseCheck.toEqual(expected);
    }
    const stringifyCheck = expect(JSON.stringify(response));
    stringifyCheck.not.toContain(text);
  } finally {
    acknowledge.resolve();
    await pending;
  }
}
it.each(releaseChanges)('checks %s before releasing a saved Correct receipt',
  withdrawsAfterSave, 120_000);

/** Suppress output that used facts withdrawn before the final reply. */
async function releasesOnlyCurrentOutput(correct: boolean)
{
  const test = await correctionFixture();
  function current()
  {
    return true;
  }
  function confirm()
  {
    return Promise.resolve(true);
  }
  const subscriber = { store: test.setup.nats.store, silo: 'test', memberId: ActorId.Alice,
    conversationId: ContextExample.ChatId, socket: test.link.socket, current, confirm };
  subscribePrivateOutput(subscriber);
  const send = vi.spyOn(test.link.socket, 'send');
  const facts = await readChatFacts(test.setup.nats.store, 'test', ContextExample.ChatId, test.turnId);
  const events = facts.memoryContext!.events.values();
  const recorded = events.next().value!;
  const evidence = memoryContextRecordedEventSchema.parse(JSON.parse(recorded)).data;
  const output = { type: DeliveryExample.PrivateReply, sequence: 2, previousSequence: 1,
    conversationId: ContextExample.ChatId, turnId: test.turnId, threadId, generation: 1,
    inputGeneration: evidence.inputGeneration, text };
  if (correct) {
    const response = await acknowledgedCorrection(test, false);
    const expected = { result: { structuredContent: { outcome: DeliveryExample.Accepted } } };
    const responseCheck = expect(response);
    responseCheck.toMatchObject(expected);
  }
  const bytes = Buffer.from(JSON.stringify(output));
  test.link.socket.emit('message', bytes);
  async function ended()
  {
    const rows = await history(test.setup.nats.store, DeliveryExample.Conversation, 'test');
    function isCompletion(row: typeof rows[number])
    {
      return row.event.type === SharedEvent.OutputLost;
    }
    assert.equal(rows.some(isCompletion), true);
  }
  const waiting = { timeout: 5000 };
  await vi.waitFor(ended, waiting);
  await test.link.settled();
  const sent = JSON.stringify(send.mock.calls);
  assert.equal(sent.includes(text), !correct);
}
it.each([false, true])('releases generated output only while its loaded revision is current: %s',
  releasesOnlyCurrentOutput, 120_000);
