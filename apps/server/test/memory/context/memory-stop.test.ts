/** @file Check that losing access to Memory stops only the affected Computer turn. */

import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { dirname } from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { memoryContextRecordedEventSchema } from '@opencrane/events-memory-context';
import { parseEventByType } from '@opencrane/events/parse';
import { natsFixture } from '@opencrane/event-store/testing';
import { history } from '@opencrane/event-store/event-history';
import { memoryScopeId } from '@opencrane/projections-memory-key-custody';
import { readChatFacts } from '@opencrane/conversations-history-summary';
import { invalidateMemoryContext } from '@opencrane/memory-turn-privacy/withdrawal';

import { fixture } from '../../../../computer/test/bridge/bridge-gate-fixture.ts';
import { savedJournal } from '../../../../computer/test/support/bridge/recovery.ts';
import { localTestProxy } from '../../../../computer/test/support/bridge/local-proxy.ts';
import { stopInvalidatedMemory } from '../../../src/memory/turns/stop.ts';
import type { StopCandidate } from '../../../src/memory/turns/stop.types.ts';
import {
  ActorId, SharedEvent, SessionFrame, WorkStatus, Execution, MessageField,
} from '../../conversations/examples.ts';
import { ContextExample } from './examples.ts';

const initialLoad = 'initial';
const recallCall = 'recall';
const firstThread = 'thread-1';
const secondThread = 'thread-2';
const agentSession = 'agent_session';
const personExample = 'person';
const factId = 'fact';
const correction = 'corrected';
const withdrawal = 'forgotten';
const resumeTurn = 'resume';
const interruptTurn = 'turn/interrupt';
const startMethod = 'turn/start';
const siloField = 'silo';
const identifierField = 'id';
const generationField = 'generation';
const envelopeCase = 'envelope';
const subjectField = 'subject';
const turnCompleted = 'completed';
const missingTurn = 'missing';
const stopTurn = 'stop';
const memoryForgotten = 'memory.forgotten';
const fileUploaded = 'file.uploaded';
const grantPath = '/grant';
const dropPath = '/drop';
const firstThreadInterrupt = 'turn/interrupt:thread-1';

let nats: Awaited<ReturnType<typeof natsFixture>>;
let computer: Awaited<ReturnType<typeof fixture>>;
const scopeId = memoryScopeId('test', personExample, ActorId.Alice);
const binding = { conversationId: ContextExample.ChatId, turnId: ContextExample.TurnId,
  requesterId: ActorId.Alice,
  assistantId: 'assistant', computerId: 'computer', generation: 1,
  threadId: firstThread, inputGeneration: '1' };
const prepared = { ...binding, projectionGeneration: 'projection', action: ContextExample.Prepared,
  delivery: null, callDigest: null, dispatchDigest: null, additions: [], scopePositions: [],
  byteCount: 0, hasOmissions: false, reason: ContextExample.Empty };
let active: { silo: string; binding: typeof binding; socket: typeof computer.socket } | undefined;

/** Read the currently attached Computer for the saved turn. */
function current()
{
  return active;
}
/** Count only interruptions of the withdrawn thread, excluding every neighbour. */
function targetInterrupt(call: string)
{
  return call === firstThreadInterrupt;
}

/** Record one more change for the next read. */
async function append(subject: string, type: string, data: object, id = randomUUID())
{
  const event = { id, commandId: id, silo: 'test', subject, type, data,
    source: 'opencrane-server', time: new Date().toISOString(), correlation: {},
    principal: { kind: ContextExample.Server, id: 'server' } };
  assert.equal(parseEventByType(event).success, true);
  const expectedSequence = await nats.store.head(subject);
  const appendCheck = expect(await nats.store.append({ event, expectedSequence }));
  appendCheck.toMatchObject({ status: WorkStatus.Appended });
  return event;
}

/** Start a test turn and wait for the specified thread. */
async function startTurn(id: string = ContextExample.TurnId,
  conversationId: string = ContextExample.ChatId, requesterId: string = ActorId.Alice,
  threadId = firstThread)
{
  const frame = { type: SessionFrame.Turn, id, conversationId, requesterId, assistantId: 'assistant',
    executionMode: Execution.Restricted, text: 'Hello', token: 'fixture', expiresAt: Date.now() + 60_000 };
  computer.send(frame);

  /** Check that the Computer started the expected thread. */
  function running()
  {
    const callsCheck = expect(computer.calls);
    callsCheck.toContain(`turn/start:${threadId}`);
  }
  await vi.waitFor(running);
  await computer.flush();
}

/** Prepare the recorded turn and connect a local Computer. */
async function setup()
{
  nats = await natsFixture();
  computer = await fixture();
  active = { silo: 'test', binding: { ...binding }, socket: computer.socket };
  await append('conversation-chat', SharedEvent.ConversationCreated, { conversationId: ContextExample.ChatId,
    createdBy: ActorId.Alice, assistantId: 'assistant', mode: agentSession });
  const hash = createHash('sha256');
  hash.update(JSON.stringify(['test', scopeId, personExample, ActorId.Alice, factId, 1]));
  await append(`scope-${scopeId}`, 'memory.written', { schemaVersion: 1, scopeId,
    scopeKind: personExample, ownerId: ActorId.Alice, memoryId: factId, revision: 1, kind: factId,
    pinned: false, expiresAt: null, sources: [], dependsOn: [],
    keyId: `key:${hash.digest('hex')}`, ciphertext: 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=' });
  await append('conversation-chat', ContextExample.Recorded, prepared);
  const position = await nats.store.head(`scope-${scopeId}`);
  await append('conversation-chat', ContextExample.Recorded, { ...prepared,
    action: ContextExample.Loaded, delivery: initialLoad, byteCount: 50,
    additions: [{ scopeId, memoryId: factId, revision: 1 }],
    scopePositions: [{ scopeId, position }] });
}

/** Close the Computer and release the event store after each case. */
async function cleanup()
{
  vi.restoreAllMocks();
  await computer?.close();
  await nats?.close();
}
beforeEach(setup);
afterEach(cleanup);

/** Withdraw the context after a correction or a forgotten fact. */
async function invalidated(kind: typeof correction | typeof withdrawal = withdrawal)
{
  const data = { schemaVersion: 1, scopeId, scopeKind: personExample, ownerId: ActorId.Alice,
    memoryId: factId, revision: 2, expectedRevision: 1 };
  let changed: object = data;
  if (kind === correction) {
    const hash = createHash('sha256');
    hash.update(JSON.stringify(['test', scopeId, personExample, ActorId.Alice, factId, 2]));
    changed = { ...data, kind: factId, pinned: false, expiresAt: null, sources: [], dependsOn: [],
      keyId: `key:${hash.digest('hex')}`, ciphertext: 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=',
      supersedes: { memoryId: factId, revision: 1 }, reason: MessageField.Human };
  }
  const cause = await append(`scope-${scopeId}`, `memory.${kind}`, changed);
  const options = { silo: 'test', store: nats.store };
  const request = { conversationId: ContextExample.ChatId, turnId: ContextExample.TurnId,
    threadId: firstThread,
    inputGeneration: '1', causeId: cause.id };
  const invalidateMemoryContextCheck = expect(await invalidateMemoryContext(options, request));
  invalidateMemoryContextCheck.toMatchObject({ status: ContextExample.Invalidated });
  const rows = await history(nats.store, 'conversation-chat', 'test');
  return memoryContextRecordedEventSchema.parse(rows.at(-1)!.event);
}
/** Let the production validator distinguish a withdrawal from other event payloads. */
function react<Payload>(event: StopCandidate<Payload>)
{
  const options = { silo: 'test', store: nats.store, current };
  return stopInvalidatedMemory(options, event);
}

/** Submit an identifiable reply so the test can detect leaked output. */
function output(threadId: string, text: string)
{
  computer.channel.notification({ method: 'item/agentMessage/delta',
    params: { threadId, itemId: 'reply', delta: text } });
}

/** Read the journal again after stopping a turn. */
async function replay()
{
  computer.frames.length = 0;
  computer.send({ type: resumeTurn, since: 0 });
  await computer.flush();
  return JSON.stringify(computer.frames);
}

/** Interrupt only the affected thread and leave the neighbouring session intact. */
async function stopsExactTurn(kind: typeof correction | typeof withdrawal, requester: string)
{
  await startTurn();
  await startTurn('other', 'other-chat', requester, secondThread);
  output(firstThread, 'withdrawn-canary');
  output(secondThread, 'unaffected-canary');
  await computer.flush();
  const event = await invalidated(kind);
  const removing = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  const grant = computer.driver.grant.bind(computer.driver);

  /** Pause while the Computer withdraws the grant for the affected thread. */
  async function heldRemoval(...args: Parameters<typeof grant>)
  {
    await grant(...args);
    if (args[0] === firstThread && !args[2]) {
      removing.resolve();
      await release.promise;
    }
  }
  computer.driver.grant = heldRemoval;
  computer.pauseAcks();
  /** Begin renewal now and inspect its failure once the stop reaches the Computer. */
  async function renewBeforeStop()
  {
    try {
      return await computer.channel.renew(firstThread);
    } catch (error) {
      assert.ok(error instanceof Error);
      return error;
    }
  }
  const renewal = renewBeforeStop();
  await computer.flush();
  try {
    assert.equal(await react(event), 'sent');
    await removing.promise;
    const renewalCheck = expect(await renewal);
    renewalCheck.toEqual(new Error('Turn ended'));
    assert.equal(computer.grants.has(firstThread), false);
    assert.equal(computer.grants.has(secondThread), true);
    const callsCheck = expect(computer.calls);
    callsCheck.not.toContain(firstThreadInterrupt);
    output(firstThread, 'late-canary');
    const replayed = await replay();
    assert.doesNotMatch(replayed, /withdrawn-canary|late-canary/u);
    const replayedCheck = expect(replayed);
    replayedCheck.toContain(ContextExample.OutputLost);
    const replayedCheckAgain = expect(replayed);
    replayedCheckAgain.toContain('unaffected-canary');
    assert.equal(await react(event), 'sent');
  } finally { release.resolve(); }

  /** Observe the single interrupt expected for this thread. */
  function interrupted()
  {
    const callsCheck = expect(computer.calls);
    callsCheck.toContain(firstThreadInterrupt);
  }
  await vi.waitFor(interrupted);
  await computer.flush();
  assert.equal(computer.calls.filter(targetInterrupt).length, 1);
  const callsCheck = expect(computer.calls);
  callsCheck.not.toContain('turn/interrupt:thread-2');
  await assert.rejects(computer.channel.renew(firstThread), /Turn ended/u);
  const before = [...computer.calls];
  const cold = { readStream: nats.store.readStream.bind(nats.store), clock: nats.store.clock };
  const facts = await readChatFacts(cold, 'test', ContextExample.ChatId, ContextExample.TurnId);
  const memoryContextCheck = expect(facts.memoryContext);
  memoryContextCheck.toMatchObject({ status: ContextExample.Invalidated, executionAvailable: false });
  assert.equal(facts.memoryContext?.references.length, 1);
  const journal = savedJournal(computer.driver);
  assert.doesNotMatch(JSON.stringify(journal.reports), /withdrawn-canary|late-canary/u);
  const callsCheckAgain = expect(computer.calls);
  callsCheckAgain.toEqual(before);
}
const isolationCases = [[correction, ActorId.Alice], [correction, ActorId.Bob],
  [withdrawal, ActorId.Alice], [withdrawal, ActorId.Bob]] as const;
it.each(isolationCases)('stops %s context while preserving %s in another session', stopsExactTurn);

const mismatches = [
  { silo: 'other' }, { conversationId: 'other' }, { turnId: 'other' },
  { requesterId: ActorId.Bob }, { assistantId: 'other' }, { computerId: 'other' },
  { generation: 2 }, { threadId: 'replacement' }, { inputGeneration: 'old-input' },
];

/** Reject a stop that addresses another live turn. */
async function refusesOtherTarget(patch: object)
{
  await startTurn();
  const event = await invalidated();
  active = { ...active!, binding: { ...binding, ...patch }, ...patch };
  assert.equal(await react(event), 'ignored');
  await computer.flush();
  assert.equal(computer.grants.has(firstThread), true);
  const callsCheck = expect(computer.calls);
  callsCheck.not.toContain(firstThreadInterrupt);
}
it.each(mismatches)('does not stop a different live binding: %j', refusesOtherTarget);

/** Reject an invalidation copied from a different source. */
async function rejectsCopiedEvidence(kind: string)
{
  await startTurn();
  const event = await invalidated();
  const candidate = structuredClone(event);
  if (kind === siloField)
    candidate.silo = 'other';
  if (kind === identifierField)
    candidate.id = 'unconfirmed';
  if (kind === generationField)
    candidate.data.inputGeneration = 'copied';
  if (kind === envelopeCase)
    candidate.time = new Date(0).toISOString();
  if (kind === subjectField)
    candidate.subject = 'conversation-other';
  assert.equal(await react(candidate), 'ignored');
  await computer.flush();
  assert.equal(computer.grants.has(firstThread), true);
}
it.each([siloField, identifierField, generationField, envelopeCase, subjectField])(
  'rejects copied or unconfirmed evidence with changed %s', rejectsCopiedEvidence);

/** Leave an already ended or missing turn alone. */
async function endedTurn(kind: typeof ContextExample.Ended | typeof turnCompleted | typeof missingTurn)
{
  await startTurn();
  const event = await invalidated();
  if (kind === ContextExample.Ended) {
    await append('conversation-chat', ContextExample.Recorded,
      { ...prepared, action: ContextExample.Ended, reason: ContextExample.Ended });
  } else if (kind === turnCompleted) {
    await append('conversation-chat', ContextExample.Completed,
      { conversationId: ContextExample.ChatId, turnId: ContextExample.TurnId });
  } else active = undefined;
  assert.equal(await react(event), 'ignored');
  assert.equal(computer.grants.has(firstThread), true);
}
it.each([ContextExample.Ended, turnCompleted, missingTurn] as const)('does not stop an %s turn', endedTurn);

/** Recheck the live thread before clearing any pending output. */
async function lateThreadStop()
{
  await startTurn();
  output(firstThread, 'current-canary');
  await computer.flush();
  computer.send({ type: stopTurn, conversationId: ContextExample.ChatId, turnId: ContextExample.TurnId,
    threadId: 'old-thread' });
  const replayed = await replay();
  const replayedCheck = expect(replayed);
  replayedCheck.toContain('current-canary');
  assert.equal(computer.grants.has(firstThread), true);
  const callsCheck = expect(computer.calls);
  callsCheck.not.toContain(firstThreadInterrupt);
}
it('checks the thread again on the computer before clearing any reply', lateThreadStop);

/** Keep the grant withdrawn even if the Computer cannot interrupt the turn. */
async function failedInterruption()
{
  const open = computer.driver.privateSession!.bind(computer.driver);

  /** Simulate an interruption failure on the active connection. */
  async function failingSession()
  {
    const session = await open();

    /** Handle the selected Computer command while preserving other requests. */
    async function rpc(
      method: Parameters<typeof session.rpc>[0], params: Parameters<typeof session.rpc>[1],
    )
    {
      if (method === interruptTurn)
        throw new Error('private-error-canary');
      return session.rpc(method, params);
    }
    return { ...session, rpc };
  }
  computer.driver.privateSession = failingSession;
  await startTurn();
  output(firstThread, 'withdrawn-canary');
  assert.equal(await react(await invalidated()), 'sent');
  await computer.flush();
  const socket = await computer.connect();
  await computer.flush(socket);
  output(firstThread, 'late-canary');
  await computer.flush(socket);
  assert.equal(computer.grants.has(firstThread), false);
  await assert.rejects(computer.channel.renew(firstThread), Error);
  assert.doesNotMatch(JSON.stringify(computer.frames), /late-canary|private-error-canary/u);

  /** Identify starts separately from interrupts on the test Computer. */
  function starts(call: string)
  {
    return call.startsWith('turn/start:');
  }
  assert.equal(computer.calls.filter(starts).length, 1);
}
it('keeps failed interruption unusable after reconnect without restarting work', failedInterruption);

/** Keep an unrelated conversation change from cancelling the stop. */
async function unrelatedActivity()
{
  await startTurn();
  const rows = await history(nats.store, 'conversation-chat', 'test');
  for (const row of rows) assert.equal(await react(row.event), 'ignored');
  const unrelated = [
    { type: memoryForgotten, data: { memoryId: 'unrelated' } },
    { type: SharedEvent.MessagePosted, data: { conversationId: ContextExample.ChatId } },
    { type: fileUploaded, data: { conversationId: ContextExample.ChatId } },
  ];
  for (const event of unrelated) assert.equal(await react<typeof event.data>(event), 'ignored');
  assert.equal(computer.grants.has(firstThread), true);
  const callsCheck = expect(computer.calls);
  callsCheck.not.toContain(firstThreadInterrupt);
}
it('ignores unrelated facts, messages, uploads and loaded evidence', unrelatedActivity);

/** Withdraw proxy privileges before the stopped turn can use them again. */
async function removesProxyAuthority()
{
  const directory = dirname(computer.driver.journal);
  const controlSocket = `${directory}/control.sock`;
  const callerPath = `${directory}/caller`;
  const local = await localTestProxy('http://127.0.0.1:1', callerPath, controlSocket);
  const owner = { turnId: ContextExample.TurnId, conversation: ContextExample.ChatId, generation: 1,
    inputGeneration: 1, expires: Date.now() + 60_000 };
  const session = local.privateCaller(owner);
  session.bind(firstThread);
  const removing = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();

  /** Request access to the proxy using the recorded credentials. */
  async function grant(thread: string, conversation: string, token: string, expires: number,
    turnId: string)
  {
    const path = token ? grantPath : dropPath;
    const data = { ...owner, thread, conversation, token, expires, turnId, computer: 'fixture' };
    await local.control(path, data);
    if (!token) {
      removing.resolve();
      await release.promise;
    }
  }
  computer.driver.grant = grant;
  const loadKey = 'a'.repeat(32);
  const tool = { key: 'oc_0123456789', serverId: 'memory', connectionId: 'server',
    definitions: ['{"name":"recall","inputSchema":{"type":"object"}}'],
    modes: { recall: 'allow' } };
  const catalogue = { ...owner, thread: firstThread, loadKey, tools: [tool] };

  /** Probe whether the stopped thread can still reach the local test tools. */
  async function listTools()
  {
    const headers = { authorization: `Bearer ${session.caller}`,
      'mcp-protocol-version': '2026-07-28', 'mcp-method': 'tools/list' };
    const metadata = { 'io.modelcontextprotocol/protocolVersion': '2026-07-28' };
    const body = JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list',
      params: { _meta: metadata } });
    const request = { method: 'POST', headers, body };
    const response = await fetch(`${local.url}/mcp/${loadKey}/oc_0123456789`, request);
    return response.text();
  }
  try {
    await startTurn();
    await local.control('/catalogue', catalogue);
    const listToolsCheck = expect(await listTools());
    listToolsCheck.toContain(recallCall);
    await local.control('/catalogue/ready', { loadKey });
    assert.equal(await react(await invalidated()), 'sent');
    await removing.promise;
    const callsCheck = expect(computer.calls);
    callsCheck.not.toContain(firstThreadInterrupt);
    const listToolsCheckAgain = expect(await listTools());
    listToolsCheckAgain.not.toContain(recallCall);
    const lateReadiness = expect(local.control('/catalogue/ready', { loadKey }));
    await lateReadiness.rejects.toThrow();
    const lateGrant = { ...owner, thread: firstThread, token: 'late', computer: 'fixture' };
    const restoredGrant = expect(local.control(grantPath, lateGrant));
    await restoredGrant.rejects.toThrow();
    const restoredTools = expect(local.control('/catalogue', catalogue));
    await restoredTools.rejects.toThrow();
  } finally {
    release.resolve();
    await computer.channel.close();
    await local.close();
  }
}
it('removes the real proxy caller, catalogue and grant before interruption finishes',
  removesProxyAuthority);

/** Recover the stop safely after the original Computer disconnects. */
async function disconnectedBeforeStop()
{
  await startTurn();
  output(firstThread, 'withdrawn-canary');
  const event = await invalidated();
  computer.socket.terminate();

  /** Confirm that the old connection has finished closing. */
  function disconnected()
  {
    assert.equal(computer.grants.has(firstThread), false);
  }
  await vi.waitFor(disconnected);
  assert.equal(await react(event), 'ignored');
  computer.frames.length = 0;
  const socket = await computer.connect();
  await computer.flush(socket);
  output(firstThread, 'late-canary');
  await computer.flush(socket);
  assert.doesNotMatch(JSON.stringify(computer.frames), /withdrawn-canary|late-canary/u);
  await assert.rejects(computer.channel.renew(firstThread), Error);
}
it('keeps a disconnected invalidated generation unusable on reconnect', disconnectedBeforeStop);

/** Replace the target during confirmation and leave the new turn alone. */
async function changesDuringConfirmation()
{
  await startTurn();
  const event = await invalidated();
  const read = nats.store.readStream.bind(nats.store);

  /** Change the live target while the worker reads the recorded turn. */
  async function* replacedDuringRead(...args: Parameters<typeof read>)
  {
    yield* read(...args);
    active = { ...active!, binding: { ...binding, inputGeneration: 'replacement' } };
  }
  const readStreamSpy = vi.spyOn(nats.store, 'readStream');
  readStreamSpy.mockImplementation(replacedDuringRead);
  assert.equal(await react(event), 'ignored');
  assert.equal(computer.grants.has(firstThread), true);
}
it('checks the current generation after confirming saved history', changesDuringConfirmation);

/** Keep a delayed stop from affecting a replacement turn. */
async function completesBeforeStopArrives()
{
  await startTurn();
  output(firstThread, 'completed-withdrawn-canary');
  await computer.flush();
  const event = await invalidated();
  let pendingFrame: string | undefined;
  const transport: { send(frame: string): void } = computer.socket;

  /** Capture the stop frame before the Computer can receive it. */
  function holdStop(frame: string)
  {
    assert.equal(typeof frame, 'string');
    pendingFrame = String(frame);
  }
  const delivery = vi.spyOn(transport, 'send');
  delivery.mockImplementation(holdStop);
  assert.equal(await react(event), 'sent');
  delivery.mockRestore();
  assert.notEqual(pendingFrame, undefined);
  computer.finish(firstThread);
  await computer.flush();
  await startTurn('next', ContextExample.ChatId, ActorId.Alice, secondThread);
  output(secondThread, 'replacement-canary');
  computer.socket.send(pendingFrame!);
  const replayed = await replay();
  const replayedCheck = expect(replayed);
  replayedCheck.not.toContain('completed-withdrawn-canary');
  const replayedCheckAgain = expect(replayed);
  replayedCheckAgain.toContain(ContextExample.OutputLost);
  assert.ok(replayed.includes('replacement-canary'));
  assert.ok(replayed.includes(ContextExample.Completed));
  assert.equal(computer.grants.has(secondThread), true);
  const callsCheck = expect(computer.calls);
  callsCheck.not.toContain(firstThreadInterrupt);
  const callsCheckAgain = expect(computer.calls);
  callsCheckAgain.not.toContain('turn/interrupt:thread-2');
}
it('clears the exact completed reply when completion races with confirmed Stop delivery',
  completesBeforeStopArrives);

/** Combine competing invalidations into a single interruption. */
async function coalescesRacingStops()
{
  await startTurn();
  output(firstThread, 'withdrawn-canary');
  const event = await invalidated();
  const removing = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  const grant = computer.driver.grant.bind(computer.driver);
  let removals = 0;

  /** Pause while the Computer withdraws the grant for the affected thread. */
  async function heldRemoval(...args: Parameters<typeof grant>)
  {
    await grant(...args);
    if (args[0] === firstThread && !args[2]) {
      removals++;
      removing.resolve();
      await release.promise;
    }
  }
  computer.driver.grant = heldRemoval;
  const stop = { type: stopTurn, conversationId: ContextExample.ChatId, turnId: ContextExample.TurnId,
    threadId: firstThread };
  try {
    const first = react(event);
    const second = react(event);
    const allCheck = expect(await Promise.all([first, second]));
    allCheck.toEqual(['sent', 'sent']);
    await removing.promise;
    computer.send(stop);
    await computer.flush();
    const removedOnce = expect.soft(removals);
    removedOnce.toBe(1);
    assert.equal(computer.grants.has(firstThread), false);
    output(firstThread, 'late-canary');
    assert.doesNotMatch(await replay(), /withdrawn-canary|late-canary/u);
  } finally {
    release.resolve();
  }

  /** Observe the single interrupt expected for this thread. */
  function interrupted()
  {
    assert.equal(computer.calls.filter(targetInterrupt).length, 1);
  }
  await vi.waitFor(interrupted);
  assert.equal(await react(event), 'sent');
  computer.send(stop);
  await computer.flush();
  assert.equal(computer.calls.filter(targetInterrupt).length, 1);
  assert.equal(removals, 1);
  await assert.rejects(computer.channel.renew(firstThread), /Turn ended/u);
}
it('coalesces racing invalidations and duplicate frames into one removal and interrupt',
  coalescesRacingStops);

/** Prevent duplicate interrupts while one is already waiting. */
async function coalescesPendingInterrupts()
{
  const open = computer.driver.privateSession!.bind(computer.driver);
  const interrupted = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();

  /** Hold the selected command until another stop reaches the Computer. */
  async function heldSession()
  {
    const session = await open();

    /** Handle the selected Computer command while preserving other requests. */
    async function rpc(
      method: Parameters<typeof session.rpc>[0], params: Parameters<typeof session.rpc>[1],
    )
    {
      const result = await session.rpc(method, params);
      if (method === interruptTurn) {
        interrupted.resolve();
        await release.promise;
      }
      return result;
    }
    return { ...session, rpc };
  }
  computer.driver.privateSession = heldSession;
  try {
    await startTurn();
    const event = await invalidated();
    assert.equal(await react(event), 'sent');
    await interrupted.promise;
    assert.equal(await react(event), 'sent');
    await computer.flush();
    assert.equal(computer.calls.filter(targetInterrupt).length, 1);
    assert.equal(computer.grants.has(firstThread), false);
  } finally {
    release.resolve();
  }
}
it('shares an interrupt still waiting for its reply across duplicate Stops',
  coalescesPendingInterrupts);

/** Withdraw the grant before interrupting a newly started turn. */
async function stopDuringStartReply()
{
  const open = computer.driver.privateSession!.bind(computer.driver);
  const releaseStart = Promise.withResolvers<void>();
  const startReturned = Promise.withResolvers<void>();

  /** Hold the selected command until another stop reaches the Computer. */
  async function heldSession()
  {
    const session = await open();

    /** Handle the selected Computer command while preserving other requests. */
    async function rpc(
      method: Parameters<typeof session.rpc>[0], params: Parameters<typeof session.rpc>[1],
    )
    {
      const result = await session.rpc(method, params);
      if (method === startMethod) {
        await releaseStart.promise;
        startReturned.resolve();
      }
      return result;
    }
    return { ...session, rpc };
  }
  computer.driver.privateSession = heldSession;
  const grant = computer.driver.grant.bind(computer.driver);
  const removing = Promise.withResolvers<void>();
  const releaseRemoval = Promise.withResolvers<void>();
  let removals = 0;

  /** Pause while the Computer withdraws the grant for the affected thread. */
  async function heldRemoval(...args: Parameters<typeof grant>)
  {
    await grant(...args);
    if (args[0] === firstThread && !args[2]) {
      removals++;
      removing.resolve();
      await releaseRemoval.promise;
    }
  }
  computer.driver.grant = heldRemoval;
  try {
    await startTurn();
    const event = await invalidated();
    assert.equal(await react(event), 'sent');
    await removing.promise;
    releaseStart.resolve();
    await startReturned.promise;
    await computer.flush();
    const beforeRemoval = expect.soft(computer.calls);
    beforeRemoval.not.toContain(firstThreadInterrupt);
    releaseRemoval.resolve();

    /** Observe the single interrupt expected for this thread. */
    function interrupted()
    {
      assert.equal(computer.calls.filter(targetInterrupt).length, 1);
    }
    await vi.waitFor(interrupted);
    assert.equal(await react(event), 'sent');
    await computer.flush();
    assert.equal(computer.calls.filter(targetInterrupt).length, 1);
    assert.equal(removals, 1);
  } finally {
    releaseStart.resolve();
    releaseRemoval.resolve();
  }
}
it('shares Stop with a delayed native start reply and waits for access removal', stopDuringStartReply);
