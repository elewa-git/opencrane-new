/** @file Check that Server pauses the affected turns before a person takes control of a Computer. */

import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { setTimeout as delay } from 'node:timers/promises';

import { z } from 'zod';
import { WebSocketServer, type WebSocket } from 'ws';
import { afterEach, expect, it, vi } from 'vitest';

import type { EventPayload } from '@opencrane/events-definitions/types';
import { computerFrameSchema } from '@opencrane/conversations-frames';
import { natsFixture } from '@opencrane/event-store/testing';
import { computerTokenAudience } from '@opencrane/auth/tokens';
import { readComputerControl, computerSummary } from '@opencrane/auth/computer-summary';
import { databases, until } from '@opencrane/authz/testing';
import { envelope } from '@opencrane/event-store/model-event';
import { conversations } from '@opencrane/projections/conversations';
import { pgDb } from '@opencrane/projections/postgres';
import { ProjectionRunner } from '@opencrane/projections/runner';
import { createLogger } from '@opencrane/observability';
import type { StopExecution, StopInput } from '@opencrane/computers-control-pausing/options';
import { savePausing } from '@opencrane/computers-control-pausing/writer';

import { socketInbox } from '../../../support/sockets/socket-inbox.ts';
import { socketClose } from '../../../support/sockets/socket-close.ts';
import {
  fixture as computerFixture,
} from '../../../../../computer/test/bridge/bridge-gate-fixture.ts';
import { SandboxClient } from '../../../../src/computers/sandbox.ts';
import { connectBridge, watchBridges } from '../../../../src/chat/bridge.ts';
import { takeoverClock, waitForControl } from '../../../support/desktop/takeover-clock.ts';
import { assistantProcessor } from '../../../../src/chat/turns/bridge-poll.ts';
import { readyBridgePass } from '../../../../src/chat/bridge/bridge-control.ts';
import {
  AccessRole, ActorId, AssistantKind, SharedEvent, SessionFrame, WorkStatus, Execution,
  MessageField, SessionContext,
} from '../../../conversations/examples.ts';
import {
  chatSubject, computerSubject, controlRequested, executorStop, ControlPhase,
  TakeoverRecord,
} from '../examples.ts';

const deliveryLimitMs = 2_000;
const pauseDeadlineMs = 30_000;
const eventType = z.object({ type: z.string() });

const BridgeReply = {
  Quiet: 'bridge_quiet',
  Gate: 'bridge_gate',
  Unavailable: 'bridge_unavailable',
  Accepted: 'bridge_gated',
  Waiting: 'approval_waiting',
  Settled: 'approval_settled',
} as const;

const GateRefusal = {
  RemovedMember: 'member',
  Generation: 'generation',
  Pod: 'podUid',
  NoTurns: 'turns',
  NoIssuer: 'issuer',
  Unverified: 'unverified',
} as const;

const Connection = {
  Connected: 'connected',
  Suspended: 'suspended',
  Idle: 'idle',
} as const;

const Interruption = {
  Before: 'before',
  After: 'after',
  Changed: 'changed',
  Stop: 'stop',
} as const;

const QuietProof = {
  Complete: 'complete',
  Unavailable: 'unavailable',
} as const;

type PausingPhase = typeof ControlPhase.Pausing | typeof ControlPhase.Paused;
type ActivePhase = typeof ControlPhase.Requested | typeof ControlPhase.Pausing;

const gatePayload = z.json();
const gateFields = z.object({ gate: gatePayload.optional() });
const gateFrame = computerFrameSchema.and(gateFields);
type GateFrame = z.output<typeof gateFrame>;

// Include deliberately malformed fields when checking that the computer refuses a receipt.
type ProofChanges = Record<string, z.core.util.JSONType>;

let cleanup: (() => Promise<void>) | undefined;

/** Release the test services and restore all intercepted calls after each attempt. */
async function closeFixture()
{
  await cleanup?.();
  cleanup = undefined;
  vi.restoreAllMocks();
}

afterEach(closeFixture);

/** Connect Server to a test Computer or a socket that can send deliberately invalid replies. */
async function setup(real = false, stopExecution?: StopExecution,
  active = false)
{
  const nats = await natsFixture();
  const computer = await computerFixture();
  if (active) {
    computer.start('first');

    /** Wait for the first turn to start before requesting a pause. */
    function running()
    {
      return computer.calls.includes('turn/start:thread-1');
    }
    await until(running);
  }
  computer.socket.terminate();
  const server = createServer();
  const sockets = new WebSocketServer({ server });
  const { frames, receive } = socketInbox(gateFrame);
  const peers: WebSocket[] = [];

  /** Keep each socket available for checking delivery and sending test replies. */
  function connected(peer: WebSocket)
  {
    peers.push(peer);
    peer.on('message', receive);
  }
  sockets.on('connection', connected);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  if (!address || typeof address === 'string')
    throw new Error('Missing port');
  const url = real ? computer.socket.url : `ws://127.0.0.1:${address.port}`;
  const options = { store: nats.store, silo: 'test', stopExecution };
  const input = { url, computerId: 'computer', assistantId: 'assistant', bearer: 'test' };
  const links: Awaited<ReturnType<typeof connectBridge>>[] = [];

  /** Save one installation change before asking the bridge to observe it. */
  async function append(subject: string, type: string, data: EventPayload)
  {
    await nats.seed([envelope('test', subject, type, data)]);
  }
  const watchers: (() => Promise<void>)[] = [];
  cleanup = close;
  const ready = { computerId: 'computer', assistantId: 'assistant', generation: 1, podUid: 'pod' };
  await append(computerSubject, SharedEvent.ComputerClaimed, { computerId: 'computer',
    assistantId: 'assistant', generation: 1, tokenId: 'token:test' });
  await append(computerSubject, SharedEvent.ComputerReady, ready);
  await append('member-alice', SharedEvent.MemberJoined, { memberId: 'alice', role: AccessRole.Member,
    email: 'alice@example.test', displayName: 'Alice', invitationId: 'invite' });
  const intent = { ...ready, conversationId: 'chat', requesterId: 'alice',
    requesterEventId: 'first', takeoverId: 'takeover', leaseId: 'takeover',
    affectedTurnIds: ['second', 'first'], reason: controlRequested };

  /** Request control over the selected turns on this Computer. */
  async function save(changes: Partial<Pick<typeof intent, 'affectedTurnIds'>> = {})
  {
    await append(computerSubject, TakeoverRecord.Requested, { ...intent, ...changes });
  }

  /** Open a Server connection with or without the issuer that signs control requests. */
  async function connect(withIssuer = true)
  {
    const issuer = withIssuer ? computer.issuer : undefined;
    const link = await connectBridge(options, input, issuer);
    links.push(link);
    return link;
  }

  /** Start the same time limit that Server applies to a pending pause. */
  async function startDeadline(link: ReturnType<typeof connectBridge>
    | Awaited<ReturnType<typeof connectBridge>>)
  {
    const dbs = await databases();
    const db = pgDb(dbs.queue);

    /** Supply the connection being observed without opening another socket. */
    async function connection()
    {
      const connected = await link;
      return { ...connected, connectionId: 1 };
    }

    /** Identify the only connection observed by this watcher. */
    function connectionId()
    {
      return 1;
    }
    const logger = createLogger('deadline-test');
    const watchOptions = { ...options, db };
    const refused = new Set<string>();
    const connections = { refused, connection, connectionId };
    const processor = assistantProcessor(watchOptions, computer.issuer, connections, logger);
    const createdAt = new Date().toISOString();
    const session = { conversationId: 'chat', assistantId: 'assistant',
      createdBy: 'alice', mode: SessionContext.Agent, assistantKind: AssistantKind.Personal,
      createdAt };
    processor.forgetMissing([session]);
    const abort = new AbortController();
    const watching = processor.watchControls(abort.signal);
    let stopped = false;

    /** Release the deadline watcher and its projection connection exactly once. */
    async function stop()
    {
      if (stopped)
        return;
      stopped = true;
      abort.abort();
      await watching;
      await dbs.close();
    }
    watchers.push(stop);
    return stop;
  }

  /** Stop the watcher before releasing sockets, the Computer and the event store. */
  async function close()
  {
    for (const stop of watchers)
      await stop();
    computer.finish('thread-1');
    for (const link of links) {
      link.socket.terminate();
      await link.settled();
    }
    for (const peer of peers)
      peer.terminate();
    sockets.close();
    server.close();
    await computer.close();
    await nats.close();
  }
  return { ...options, computer, frames, peers, ready, append, save, connect, startDeadline, close, url };
}

/** Build an independent example of a Computer reporting that its turns have stopped. */
function quiet(changes: ProofChanges = {})
{
  return { type: BridgeReply.Quiet, takeoverId: 'takeover', generation: 1,
    affectedTurnIds: ['first', 'second'], epoch: 'first-epoch', interruptedTurnIds: ['first'],
    preparingTurnIds: [], runningTurnIds: [], loadedThreadIds: [], heldApprovalIds: [],
    executorProof: QuietProof.Unavailable, browserProof: QuietProof.Unavailable, ...changes };
}

/** Identify a control request before any conversation resumes. */
function isGate(frame: GateFrame)
{
  return frame.type === BridgeReply.Gate;
}

/** Compare messages in the order the Computer received them. */
function frameType(frame: GateFrame)
{
  return frame.type;
}

/** Ask a real Computer to confirm the pause without saving a new event. */
async function realReceipt()
{
  const test = await setup(true);
  const link = await test.connect();
  await test.save();
  const before = await test.store.head(computerSubject);
  const start = performance.now();
  await link.control.send();

  /** Wait for a control reply on this connection. */
  function received()
  {
    return link.control.receipt?.type === BridgeReply.Quiet;
  }
  await until(received, deliveryLimitMs);
  assert.ok(performance.now() - start < deliveryLimitMs);
  const receiptCheck = expect(link.control.receipt);
  receiptCheck.toMatchObject({ type: BridgeReply.Quiet,
    affectedTurnIds: ['first', 'second'], executorProof: QuietProof.Unavailable,
      browserProof: QuietProof.Unavailable });
  assert.equal(link.rejection, undefined);
  assert.equal(await test.store.head(computerSubject), before);
}

it('delivers saved intent on a connected real computer and accepts its quiet receipt', realReceipt);

/** Require exactly one signed request before work resumes after reconnection. */
async function firstOnReconnect()
{
  const test = await setup();
  await test.save();
  for (let attempt = 0; attempt < 2; attempt++) {
    test.frames.length = 0;
    const link = await test.connect();
    await test.save();
    await link.control.send();

    /** Wait for the Computer to receive the expected messages. */
    function resumed()
    {
      return test.frames.length >= 2;
    }
    await until(resumed);
    assert.equal(test.frames[0]?.type, BridgeReply.Gate);
    assert.equal(test.frames[1]?.type, SessionFrame.Resume);
    const gates = test.frames.filter(isGate);
    assert.equal(gates.length, 1);
    const binding = test.computer.verifyGate(test.frames[0]?.gate);
    assert.deepEqual(binding, { takeoverId: 'takeover', generation: 1,
      affectedTurnIds: ['first', 'second'] });
    link.socket.terminate();
  }
}

it('sends one signed gate first on each idle link, before resume, despite repeated intent',
  firstOnReconnect);

const invalidReceipts = [
  { takeoverId: 'foreign' }, { generation: 2 }, { affectedTurnIds: ['second', 'first'] },
  { preparingTurnIds: ['first'] }, { runningTurnIds: ['first'] },
  { loadedThreadIds: ['thread'] }, { heldApprovalIds: ['approval'] },
  { interruptedTurnIds: ['foreign'] }, { executorProof: 'quiet' }, { browserProof: 'quiet' },
  { extra: true }, { epoch: '' },
];

/** Require a closed connection and unchanged history after an invalid reply. */
async function refusesReceipt(changes: ProofChanges, previous = false, saved = true)
{
  const test = await setup();
  if (saved)
    await test.save();
  const before = await test.store.head(computerSubject);
  const link = await test.connect();
  const peer = test.peers[0];
  assert.ok(peer);
  if (previous) {
    peer.send(JSON.stringify(quiet()));

    /** Wait for a control reply on this connection. */
    function received()
    {
      return link.control.receipt !== undefined;
    }
    await until(received);
  }
  const closed = socketClose(peer);
  peer.send(JSON.stringify(quiet(changes)));
  const [code, reason] = await closed;
  assert.equal(code, 1008);
  assert.equal(String(reason), 'Invalid bridge receipt');
  assert.equal(link.control.receipt, undefined);
  assert.equal(await test.store.head(computerSubject), before);
}

/** Change one field in a reply to a genuine request. */
async function forgedReceipt(changes: ProofChanges)
{
  await refusesReceipt(changes);
}

it.each(invalidReceipts)('refuses a forged receipt %j without saving it', forgedReceipt);

/** Send an unsolicited receipt before any request is saved. */
async function noGate()
{
  await refusesReceipt({}, false, false);
}

it('refuses a receipt without a gate', noGate);

/** Reject an attempt to replace a receipt from an earlier execution. */
async function changedEpoch(epoch: string)
{
  await refusesReceipt({ epoch }, true);
}

it.each(['second-epoch', 'replaced-epoch'])('refuses a changed epoch %s', changedEpoch);

/** Keep an unavailable reply local to the connection that received it. */
async function unavailable()
{
  const test = await setup();
  await test.save();
  const link = await test.connect();
  const receipt = { type: BridgeReply.Unavailable, takeoverId: 'takeover', generation: 1,
    affectedTurnIds: ['first', 'second'], epoch: 'unavailable-epoch' };
  const peer = test.peers[0];
  assert.ok(peer);
  peer.send(JSON.stringify(receipt));

  /** Wait for a control reply on this connection. */
  function received()
  {
    return link.control.receipt !== undefined;
  }
  await until(received);
  assert.deepEqual(link.control.receipt, receipt);
}

it('keeps an unavailable receipt only on its link', unavailable);

/** Withhold a control request when the caller or the Computer no longer qualifies. */
async function skipsGate(cause: string)
{
  const test = await setup();
  await test.save();
  if (cause === GateRefusal.RemovedMember) {
    await test.append('member-alice', 'member.removed', { memberId: 'alice', removedBy: ActorId.Owner });
  }
  if (cause === GateRefusal.Generation || cause === GateRefusal.Pod) {
    const change = cause === GateRefusal.Generation ? { generation: 2 } : { podUid: 'replacement' };
    await test.append(computerSubject, SharedEvent.ComputerReady, { ...test.ready, ...change });
  }
  if (cause === GateRefusal.NoTurns) {
    const affectedTurnIds: string[] = [];
    for (let index = 0; index < 65; index++) affectedTurnIds.push(`turn-${index}`);
    await test.save({ affectedTurnIds });
  }
  if (cause === GateRefusal.Unverified) {
    await test.append(computerSubject, 'takeover.started', {
      assistantId: 'assistant', computerId: 'computer', requestedBy: 'alice' });
  }
  const link = await test.connect(cause !== GateRefusal.NoIssuer);
  await link.control.send();

  /** Wait for the Computer to receive the expected messages. */
  function resumed()
  {
    return test.frames.length > 0;
  }
  await until(resumed);
  const types = test.frames.map(frameType);
  assert.deepEqual(types, [SessionFrame.Resume]);
}

it.each([GateRefusal.NoIssuer, GateRefusal.RemovedMember, GateRefusal.Generation, GateRefusal.Pod,
  GateRefusal.NoTurns, GateRefusal.Unverified])(
  'sends resume without a gate after %s refusal', skipsGate);

/** Check when the watcher should wake an idle or disconnected Computer. */
async function watchesIdle(mode: string)
{
  const test = await setup();
  const dbs = await databases();
  const db = pgDb(dbs.queue);
  const logger = createLogger('gate-test', { level: 'silent' });
  const runner = new ProjectionRunner(db, test.store, logger);
  await test.append('assistant-assistant', SharedEvent.AssistantCreated, {
    assistantId: 'assistant', ownerId: 'alice', kind: AssistantKind.Personal });
  await test.append(chatSubject, SharedEvent.ConversationCreated, {
    conversationId: 'chat', assistantId: 'assistant', createdBy: 'alice', mode: SessionContext.Agent });
  await runner.initialise(conversations);
  await runner.run(conversations);
  const kube = new SandboxClient('http://unused', 'test', 'http://unused', 'http://unused');
  const credentialsSpy = vi.spyOn(kube, 'credentials');
  credentialsSpy.mockResolvedValue(undefined);
  const stop = new AbortController();
  if (mode === Connection.Connected || mode === Connection.Suspended) {

    const encrypted = { utterance: 'Hello' };
    await test.append(chatSubject, SharedEvent.MessagePosted, { conversationId: 'chat',
      authorId: 'alice', authorKind: MessageField.Human, contentType: MessageField.Text, ...encrypted });
  }
  if (mode !== Connection.Connected)
    await test.save();
  if (mode === GateRefusal.Unverified) {
    await test.append(computerSubject, 'takeover.started', {
      assistantId: 'assistant', computerId: 'computer', requestedBy: 'alice' });
  }
  if (mode === Connection.Suspended) {
    await test.append(computerSubject, 'computer.suspended', {
      computerId: 'computer', assistantId: 'assistant' });
  }
  const work = watchBridges({ ...test, db }, test.computer.issuer, kube, test.url, stop.signal, logger);
  try {
    if (mode === Connection.Suspended || mode === GateRefusal.Unverified) {
      const before = await test.store.head(computerSubject);
      await delay(750);
      assert.equal(test.peers.length, 0);
      assert.equal(await test.store.head(computerSubject), before);
      return;
    }
    if (mode === Connection.Connected) {

      /** Wait for the Computer to receive the expected messages. */
      function resumed()
      {
        return test.frames.length > 0;
      }
      await until(resumed, deliveryLimitMs);
      assert.equal(test.frames[0]?.type, SessionFrame.Resume);
      await test.save();
    }

    /** Wait until a signed request reaches the Computer. */
    function gated()
    {
      return test.frames.some(isGate);
    }
    const start = performance.now();
    await until(gated, deliveryLimitMs);
    assert.ok(performance.now() - start < deliveryLimitMs);
    if (mode === Connection.Connected)
      return;
    assert.equal(test.frames[0]?.type, BridgeReply.Gate);
    const peer = test.peers[0];
    assert.ok(peer);
    peer.close(mode === SessionFrame.Refused ? 1008 : 1000, 'Computer refused');
    await delay(750);
    if (mode === SessionFrame.Refused)
      assert.equal(test.peers.length, 1);
    else assert.equal(test.peers.length, 2);
  } finally {
    stop.abort();
    await work;
    await dbs.close();
  }
}

it.each([Connection.Idle, Connection.Connected, SessionFrame.Refused, Connection.Suspended,
  GateRefusal.Unverified])(
  'polls saved control intent with a %s computer', watchesIdle);

/** Leave an older readiness record valid until new work needs control. */
async function legacyReady()
{
  const test = await setup();
  const identity = { computerId: 'computer', assistantId: 'assistant' };
  await test.append(computerSubject, SharedEvent.ComputerReady, identity);
  const before = await test.store.head(computerSubject);
  const pass = await readyBridgePass(test, identity, test.computer.issuer);
  const claims = await test.computer.issuer.verify(pass.value, computerTokenAudience);
  assert.equal(claims['generation'], 1);
  assert.equal(await test.store.head(computerSubject), before);
}

it('keeps legacy ready connections working without waking or writing', legacyReady);

/** Require control delivery within its time limit even while a chat read stalls. */
async function gateDuringSlowChat(connected: boolean)
{
  const test = await setup();
  const dbs = await databases();
  const db = pgDb(dbs.queue);
  const logger = createLogger('gate-test', { level: 'silent' });
  const runner = new ProjectionRunner(db, test.store, logger);
  await test.append('assistant-assistant', SharedEvent.AssistantCreated, {
    assistantId: 'assistant', ownerId: 'alice', kind: AssistantKind.Personal });
  await test.append(chatSubject, SharedEvent.ConversationCreated, {
    conversationId: 'chat', assistantId: 'assistant', createdBy: 'alice', mode: SessionContext.Agent });
  await runner.initialise(conversations);
  await runner.run(conversations);
  const kube = new SandboxClient('http://unused', 'test', 'http://unused', 'http://unused');
  const credentialsSpy = vi.spyOn(kube, 'credentials');
  credentialsSpy.mockResolvedValue(undefined);
  const stop = new AbortController();
  const reading = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  const readStream = test.store.readStream.bind(test.store);

  /** Delay the chat history read without blocking the control stream. */
  async function* holdChat(...args: Parameters<typeof readStream>)
  {
    if (args[0] === chatSubject) {
      reading.resolve();
      await release.promise;
    }
    yield* readStream(...args);
  }
  if (connected) {

    const encrypted = { utterance: 'Hello' };
    await test.append(chatSubject, SharedEvent.MessagePosted, { conversationId: 'chat',
      authorId: 'alice', authorKind: MessageField.Human, contentType: MessageField.Text, ...encrypted });
  } else {
    const readStreamSpy = vi.spyOn(test.store, 'readStream');
    readStreamSpy.mockImplementation(holdChat);
  }
  const work = watchBridges({ ...test, db }, test.computer.issuer, kube, test.url, stop.signal, logger);
  let holdUntil = 0;
  try {
    if (connected) {

      /** Wait for the Computer to receive the expected messages. */
      function resumed()
      {
        return test.frames.some(isResume);
      }
      await until(resumed, deliveryLimitMs);
      const readStreamSpy = vi.spyOn(test.store, 'readStream');
      readStreamSpy.mockImplementation(holdChat);
      await test.append(chatSubject, 'agent.turn_stop_requested', {
        conversationId: 'chat', turnId: 'first', requestedBy: 'alice' });
    }
    await reading.promise;
    await test.save({ affectedTurnIds: [] });
    const start = performance.now();
    holdUntil = start + 2300;

    /** Wait until a signed request reaches the Computer. */
    function gated()
    {
      return test.frames.some(isGate);
    }
    await until(gated, deliveryLimitMs);
    assert.ok(performance.now() - start < deliveryLimitMs);
    const gate = test.frames.find(isGate);
    const binding = test.computer.verifyGate(gate?.gate);
    assert.deepEqual(binding, { takeoverId: 'takeover', generation: 1, affectedTurnIds: [] });
    assert.equal(test.frames.filter(isGate).length, 1);
  } finally {
    await delay(Math.max(0, holdUntil - performance.now()));
    release.resolve();
    stop.abort();
    await work;
    await dbs.close();
  }
}

it.each([false, true])(
  'sends a verified gate within two seconds while chat is held for 2300 ms, connected: %s',
  gateDuringSlowChat);

/** Recognise the request to resume work after replay. */
function isResume(frame: GateFrame)
{
  return frame.type === SessionFrame.Resume;
}

/** Keep the pause request ahead of work while replay is waiting. */
async function gateDuringReplay(savedBefore: boolean)
{
  const test = await setup();
  if (savedBefore)
    await test.save();
  const reading = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  const subscribe = test.store.subscribe.bind(test.store);

  /** Hold the read until the test releases the pending replay. */
  async function* holdReplay(...args: Parameters<typeof subscribe>)
  {
    reading.resolve();
    await release.promise;
    yield* subscribe(...args);
  }
  const subscriptions = vi.spyOn(test.store, 'subscribe');
  subscriptions.mockImplementation(holdReplay);
  const connecting = test.connect();
  try {
    await reading.promise;
    if (!savedBefore)
      await test.save();

    /** Wait until a signed request reaches the Computer. */
    function gated()
    {
      return test.frames.some(isGate);
    }
    await until(gated, 500);
    assert.deepEqual(test.frames.map(frameType), [BridgeReply.Gate]);
    const binding = test.computer.verifyGate(test.frames[0]?.gate);
    assert.deepEqual(binding, { takeoverId: 'takeover', generation: 1,
      affectedTurnIds: ['first', 'second'] });
  } finally {
    release.resolve();
    await connecting;
  }

  /** Wait for the Computer to receive the expected messages. */
  function resumed()
  {
    return test.frames.some(isResume);
  }
  await until(resumed);
  assert.deepEqual(test.frames.map(frameType), [BridgeReply.Gate, SessionFrame.Resume]);
}

it.each([true, false])('sends the gate before report replay finishes, intent saved before: %s',
  gateDuringReplay);

/** Refresh the control request when the active turn closes during signing. */
async function gateAfterTurnCloses()
{
  const test = await setup();
  await test.save();
  const sign = test.computer.issuer.takeoverGate.bind(test.computer.issuer);
  let changed = false;

  /** Finish one turn between reading and signing the control request. */
  async function closeDuringSigning(...args: Parameters<typeof sign>)
  {
    const issued = await sign(...args);
    if (!changed) {
      changed = true;
      await test.append(computerSubject, SharedEvent.ComputerClosed, {
        computerId: 'computer', assistantId: 'assistant', conversationId: 'chat',
        turnId: 'first', requesterId: 'alice', task: 'chat_turn', status: WorkStatus.Completed });
    }
    return issued;
  }
  const takeoverGateSpy = vi.spyOn(test.computer.issuer, 'takeoverGate');
  takeoverGateSpy.mockImplementation(closeDuringSigning);
  await test.connect();

  /** Wait for the Computer to receive the expected messages. */
  function resumed()
  {
    return test.frames.some(isResume);
  }
  await until(resumed, deliveryLimitMs);
  assert.equal(changed, true);
  assert.deepEqual(test.frames.map(frameType), [BridgeReply.Gate, SessionFrame.Resume]);
  const binding = test.computer.verifyGate(test.frames[0]?.gate);
  assert.deepEqual(binding, { takeoverId: 'takeover', generation: 1,
    affectedTurnIds: ['first', 'second'] });
}

it('retries unchanged control after a turn closes during signing, before sending resume',
  gateAfterTurnCloses);

/** Share one pending signature with a simultaneous report replay. */
async function gateSigningDuringReplay()
{
  const test = await setup();
  const replaying = Promise.withResolvers<void>();
  const replayRelease = Promise.withResolvers<void>();
  const signing = Promise.withResolvers<void>();
  const signRelease = Promise.withResolvers<void>();
  const subscribe = test.store.subscribe.bind(test.store);

  /** Hold the read until the test releases the pending replay. */
  async function* holdReplay(...args: Parameters<typeof subscribe>)
  {
    replaying.resolve();
    await replayRelease.promise;
    yield* subscribe(...args);
  }
  const subscriptions = vi.spyOn(test.store, 'subscribe');
  subscriptions.mockImplementation(holdReplay);
  const sign = test.computer.issuer.takeoverGate.bind(test.computer.issuer);

  /** Hold the signature long enough to observe a second delivery attempt. */
  async function holdSigning(...args: Parameters<typeof sign>)
  {
    signing.resolve();
    await signRelease.promise;
    return sign(...args);
  }
  const signer = vi.spyOn(test.computer.issuer, 'takeoverGate');
  signer.mockImplementation(holdSigning);
  const connecting = test.connect();
  try {
    await replaying.promise;
    await test.save();
    await signing.promise;
    replayRelease.resolve();
    // Let replay and another timer check finish while signing is still held.
    await delay(350);
    const frames = expect(test.frames);
    frames.toEqual([]);
    assert.equal(signer.mock.calls.length, 1);
  } finally {
    replayRelease.resolve();
    signRelease.resolve();
    await connecting;
  }

  /** Wait for the Computer to receive the expected messages. */
  function resumed()
  {
    return test.frames.some(isResume);
  }
  await until(resumed, deliveryLimitMs);
  assert.deepEqual(test.frames.map(frameType), [BridgeReply.Gate, SessionFrame.Resume]);
  test.computer.verifyGate(test.frames[0]?.gate);
}

it('waits for one in-flight gate when intent arrives during report replay',
  gateSigningDuringReplay);

/** Record the pause state supported by the supervisor and replay it safely. */
async function savesPausing(phase: PausingPhase)
{
  const stops: StopInput[] = [];

  /** Return a bound supervisor reply with the selected proof of inactivity. */
  function stopExecution(input: StopInput)
  {
    stops.push(input);
    const { computerId: _computer, ...binding } = input;
    const receipt = { kind: executorStop, ...binding, epoch: 'supervisor-epoch',
      executionQuiet: true, executionInventory: [], desktopInventory: [],
      quietProof: phase === ControlPhase.Paused ? QuietProof.Complete : QuietProof.Unavailable,
      controlEnabled: false };
    return Promise.resolve(receipt);
  }
  const test = await setup(true, stopExecution);
  await test.save();
  const link = await test.connect();

  /** Continue control delivery until the expected state has been recorded. */
  async function pausing()
  {
    const control = await readComputerControl(test.store, test.silo, 'assistant');
    await link.control.send();
    return control?.phase === phase;
  }
  await until(pausing, deliveryLimitMs);
  assert.deepEqual(stops[0], { computerId: 'computer', podUid: 'pod', generation: 1,
    takeoverId: 'takeover', affectedTurnIds: ['first', 'second'] });
  await link.control.send();
  const rebuilt = computerSummary.empty();
  const types: string[] = [];
  for await (const row of test.store.readStream(computerSubject)) {
    computerSummary.add(rebuilt, row);
    types.push(row.event.type);
  }
  assert.equal(rebuilt.control?.phase, phase);
  const expected: string[] = [SharedEvent.ComputerClaimed, SharedEvent.ComputerReady,
    TakeoverRecord.Requested, TakeoverRecord.Pausing];
  if (phase === ControlPhase.Paused)
    expected.push(TakeoverRecord.Paused);
  assert.deepEqual(types, expected);
  await refusesLateWork(test.computer, link.socket);
}

it.each([ControlPhase.Pausing, ControlPhase.Paused] as const)(
  'saves %s from bound proof and replays without effects', savesPausing);

const badStops = [
  {}, { podUid: 'other' }, { generation: 2 }, { takeoverId: 'other' },
  { affectedTurnIds: [] }, { epoch: '' }, { executionQuiet: false },
  { executionInventory: ['process'] }, { quietProof: 'partial' },
  { controlEnabled: true }, { rawOutput: 'protected-process' },
];

/** Describe a supervisor stop with selected fields changed for refusal tests. */
function stopped(input: StopInput, changes: ProofChanges = {})
{
  const { computerId: _computer, ...binding } = input;
  return { kind: executorStop, ...binding, epoch: 'supervisor-epoch',
    executionQuiet: true, executionInventory: [], desktopInventory: [], quietProof: QuietProof.Unavailable,
    controlEnabled: false, ...changes };
}

/** Leave the control request pending after an invalid supervisor result. */
async function refusesStop(changes: ProofChanges)
{
  const completed = Promise.withResolvers<void>();

  /** Control when the supervisor can acknowledge a request to stop work. */
  function stop(input: StopInput)
  {
    completed.resolve();
    if (Object.keys(changes).length === 0)
      return Promise.resolve({});
    return Promise.resolve(stopped(input, changes));
  }
  const test = await setup(true, stop);
  await test.save();
  const before = await test.store.head(computerSubject);
  const link = await test.connect();
  await completed.promise;
  await link.control.settled();
  assert.equal(await test.store.head(computerSubject), before);
  const readComputerControlCheck = expect(await readComputerControl(test.store, test.silo, 'assistant'));
  readComputerControlCheck
    .toMatchObject({ phase: ControlPhase.Requested });
}

it.each(badStops)('keeps requested after an empty or forged supervisor result %j', refusesStop);

/** Recover a lost reply or interrupted write once on the replacement connection. */
async function recoversTransition(fault: string, phase: PausingPhase)
{
  const stopping = Promise.withResolvers<void>();
  const appendInterrupted = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  let first = true;

  /** Control when the supervisor can acknowledge a request to stop work. */
  async function stop(input: StopInput)
  {
    stopping.resolve();
    await release.promise;
    if (first && fault === Interruption.Stop) {
      first = false;
      throw new Error('protected-process');
    }
    const quietProof = phase === ControlPhase.Paused ? QuietProof.Complete : QuietProof.Unavailable;
    return stopped(input, { quietProof });
  }
  const test = await setup(true, stop);
  await test.save();
  const before = await test.store.head(computerSubject);
  const append = test.store.append.bind(test.store);

  /** Interrupt the selected transition on either side of its write. */
  async function interruptedAppend(...args: Parameters<typeof append>)
  {
    const event = eventType.parse(args[0].event);
    if (first && event.type === `takeover.${phase}`) {
      if (fault === Interruption.After)
        await append(...args);
      appendInterrupted.resolve();
      throw new Error('Lost append reply');
    }
    return append(...args);
  }
  if (fault === Interruption.Before || fault === Interruption.After) {
    const appendSpy = vi.spyOn(test.store, 'append');
    appendSpy.mockImplementation(interruptedAppend);
  }
  const link = await test.connect();
  await stopping.promise;
  if (fault === Interruption.Changed) {
    await test.append(computerSubject, SharedEvent.ComputerClosed, {
      computerId: 'computer', assistantId: 'assistant', conversationId: 'chat',
      turnId: 'first', requesterId: 'alice', task: 'chat_turn', status: WorkStatus.Completed });
  }
  release.resolve();
  await link.control.settled();
  if (phase === ControlPhase.Paused) {

    /** Wait for a quiet receipt before releasing the next transition. */
    function quietReceived()
    {
      return link.control.receipt?.type === BridgeReply.Quiet;
    }
    await until(quietReceived);
    await link.control.send();
    await link.control.settled();
    await appendInterrupted.promise;
  }
  const recorded = fault === Interruption.Changed || fault === Interruption.After;
  const expected = before + Number(phase === ControlPhase.Paused) + Number(recorded);
  assert.equal(await test.store.head(computerSubject), expected);
  link.socket.terminate();
  await link.settled();
  first = false;
  const reconnected = await test.connect();

  /** Continue control delivery until the expected state has been recorded. */
  async function pausing()
  {
    const control = await readComputerControl(test.store, test.silo, 'assistant');
    await reconnected.control.send();
    return control?.phase === phase;
  }
  await until(pausing);
  await reconnected.control.settled();
  const transitions: string[] = [];
  for await (const row of test.store.readStream(computerSubject)) {
    if (row.event.type.startsWith('takeover.'))
      transitions.push(row.event.type);
  }
  const expectedTransitions: string[] = [TakeoverRecord.Requested, TakeoverRecord.Pausing];
  if (phase === ControlPhase.Paused)
    expectedTransitions.push(TakeoverRecord.Paused);
  assert.deepEqual(transitions, expectedTransitions);
  await refusesLateWork(test.computer, reconnected.socket);
}

/** Resume the interrupted request before the supervisor has confirmed a full pause. */
async function recoversPausing(fault: string)
{
  await recoversTransition(fault, ControlPhase.Pausing);
}

it.each([Interruption.Before, Interruption.After, Interruption.Changed, Interruption.Stop])(
  'recovers one pausing transition after %s interruption without admitting work', recoversPausing);

/** Reject a late attempt to start a new thread after control changes. */
async function refusesLateWork(computer: Awaited<ReturnType<typeof computerFixture>>,
  socket: WebSocket)
{
  const turn = { type: SessionFrame.Turn, id: 'late', conversationId: 'late', assistantId: 'assistant',
    executionMode: Execution.MemoryFree, text: 'Hello', token: 'initial', expiresAt: Date.now() + 60_000 };
  socket.send(JSON.stringify(turn));
  await computer.flush(socket);
  assert.equal(computer.calls.some(isThreadStart), false);
  assert.equal(computer.grants.size, 0);
}

/** Identify the command that would start additional work. */
function isThreadStart(method: string)
{
  return method.startsWith('thread/start:');
}

/** Require a stop before a reconnect can release work held during replay. */
async function stopsBeforeResume()
{
  const stops: StopInput[] = [];
  const releaseStop = Promise.withResolvers<void>();
  let replayRelease = Promise.withResolvers<void>();
  let replayEntered = Promise.withResolvers<void>();
  let replayHeld = false;

  /** Control when the supervisor can acknowledge a request to stop work. */
  async function stop(input: StopInput)
  {
    stops.push(input);
    await releaseStop.promise;
    return stopped(input);
  }
  const test = await setup(true, stop, true);
  const start = performance.now();
  await test.save();
  const head = test.store.head.bind(test.store);

  /** Pause the position check to keep report replay in progress. */
  async function holdReportPosition(...args: Parameters<typeof head>)
  {
    if (args.length === 0 && !replayHeld) {
      replayHeld = true;
      replayEntered.resolve();
      await replayRelease.promise;
    }
    return head(...args);
  }
  const headSpy = vi.spyOn(test.store, 'head');
  headSpy.mockImplementation(holdReportPosition);
  // Advance only interval retries; keep the two-second deadline and service timers real.
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
  const connecting = test.connect();
  try {

    /** Wait for the original supervisor request to arrive. */
    function stopping()
    {
      return stops.length > 0;
    }
    await until(stopping, deliveryLimitMs);
    assert.ok(performance.now() - start < deliveryLimitMs);
    await replayEntered.promise;
    const callsCheck = expect(test.computer.calls);
    callsCheck.toContain('turn/interrupt:thread-1');
    const readComputerControlCheck = expect(await readComputerControl(test.store, test.silo, 'assistant'));
    readComputerControlCheck
      .toMatchObject({ phase: ControlPhase.Requested });
    // Force timer retries while the root stop is pending to check that they share one call.
    await vi.advanceTimersByTimeAsync(750);
    assert.equal(stops.length, 1);
    releaseStop.resolve();

    /** Continue control delivery until the expected state has been recorded. */
    async function pausing()
    {
      const control = await readComputerControl(test.store, test.silo, 'assistant');
      return control?.phase === ControlPhase.Pausing;
    }
    await until(pausing, deliveryLimitMs);
    assert.deepEqual(stops, [{ computerId: 'computer', podUid: 'pod', generation: 1,
      takeoverId: 'takeover', affectedTurnIds: ['first', 'second'] }]);
  } finally {
    vi.useRealTimers();
    releaseStop.resolve();
    replayRelease.resolve();
    const link = await connecting;
    link.socket.terminate();
    await link.settled();
  }

  // Keep replay blocked on both connections: this fixture has no saved chat for its reports.
  replayRelease = Promise.withResolvers<void>();
  replayEntered = Promise.withResolvers<void>();
  replayHeld = false;
  const reconnecting = test.connect();
  try {
    await replayEntered.promise;
    assert.equal(stops.length, 1);
    // Delay the terminal notification until the new connection is waiting to resume.
    test.computer.finish('thread-1');

    /** Check that the replacement link repeats the required stop. */
    function stoppedAgain()
    {
      return stops.length > 1;
    }
    await until(stoppedAgain, deliveryLimitMs);
    assert.ok(stops.length > 1);
    const readComputerControlCheck = expect(await readComputerControl(test.store, test.silo, 'assistant'));
    readComputerControlCheck
      .toMatchObject({ phase: ControlPhase.Pausing });
  } finally {
    replayRelease.resolve();
    const reconnected = await reconnecting;
    reconnected.socket.terminate();
    await reconnected.settled();
  }
}

it('calls root stop within two seconds while reconnect resume waits for active work',
  stopsBeforeResume);

const badAcceptances = [
  { takeoverId: 'old-takeover' }, { generation: 2 }, { affectedTurnIds: ['first'] },
  { affectedTurnIds: ['second', 'first'] }, { epoch: '' }, { extra: true },
];

/** Refuse a stale acknowledgement before asking the supervisor to stop work. */
async function refusesAcceptance(changes: ProofChanges, saved = true)
{
  const stops: StopInput[] = [];

  /** Control when the supervisor can acknowledge a request to stop work. */
  function stop(input: StopInput)
  {
    stops.push(input);
    return Promise.resolve(stopped(input));
  }
  const test = await setup(false, stop);
  if (saved)
    await test.save();
  const before = await test.store.head(computerSubject);
  const link = await test.connect();
  const peer = test.peers[0];
  assert.ok(peer);
  const closed = socketClose(peer);
  const receipt = { type: BridgeReply.Accepted, takeoverId: 'takeover', generation: 1,
    affectedTurnIds: ['first', 'second'], epoch: 'old-epoch', ...changes };
  peer.send(JSON.stringify(receipt));
  const [code, reason] = await closed;
  assert.equal(code, 1008);
  assert.equal(String(reason), 'Invalid bridge receipt');
  await link.control.settled();
  assert.deepEqual(stops, []);
  assert.equal(await test.store.head(computerSubject), before);
}

/** Check one change to the identity of the acknowledged request. */
async function forgedAcceptance(changes: ProofChanges)
{
  await refusesAcceptance(changes);
}

it.each(badAcceptances)('refuses a forged or old acceptance %j before root stop',
  forgedAcceptance);

/** Refuse an acknowledgement when the connection has no saved control request. */
async function replayedAcceptance()
{
  await refusesAcceptance({}, false);
}

it('refuses a replayed acceptance on a connection without saved intent', replayedAcceptance);

/** Exercise recovery after the supervisor confirms the Computer is quiet. */
async function recoversPaused(fault: string)
{
  await recoversTransition(fault, ControlPhase.Paused);
}

it.each([Interruption.Before, Interruption.After])('recovers one paused event after %s append interruption',
  recoversPaused);

/** Require current evidence from the bridge as well as the supervisor. */
async function requiresCurrentQuiet(changes: ProofChanges | undefined)
{

  /** Control when the supervisor can acknowledge a request to stop work. */
  function stop(input: StopInput)
  {
    return Promise.resolve(stopped(input, { quietProof: QuietProof.Complete }));
  }
  const test = await setup(false, stop);
  await test.save();
  const pausing = {
    ...test.ready, takeoverId: 'takeover', affectedTurnIds: ['first', 'second'],
    bridgeEpoch: 'first-epoch', supervisorEpoch: 'supervisor-epoch',
    executionProof: 'exited', quietProof: QuietProof.Unavailable,
  };
  await test.append(computerSubject, TakeoverRecord.Pausing, pausing);
  const position = await test.store.head(computerSubject);
  const link = await test.connect();
  const acceptance = { type: BridgeReply.Accepted, takeoverId: 'takeover', generation: 1,
    affectedTurnIds: ['first', 'second'], epoch: 'first-epoch' };
  link.control.receive(acceptance);
  await link.control.settled();
  if (changes)
    link.control.receive(quiet(changes));
  await link.control.settled();
  assert.equal(await test.store.head(computerSubject), position);
}

it.each([undefined, { epoch: 'old-epoch' }, { preparingTurnIds: ['first'] },
  { runningTurnIds: ['first'] }, { loadedThreadIds: ['thread'] }, { heldApprovalIds: ['hold'] }])(
  'requires current empty bridge proof before complete root proof %j', requiresCurrentQuiet);

/** Release evidence on either side of the deadline and verify the saved outcome. */
async function heldProofDeadline(phase: ActivePhase, elapsed: number,
  deadlineWatching = true)
{
  let stops = 0;
  const entered = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();

  /** Control when the supervisor can acknowledge a request to stop work. */
  async function stop(input: StopInput)
  {
    stops++;
    entered.resolve();
    await release.promise;
    return stopped(input, { quietProof: QuietProof.Complete });
  }
  const test = await setup(true, stop);
  await test.save();
  const requested = await readComputerControl(test.store, test.silo, 'assistant');
  if (!requested || requested.phase !== ControlPhase.Requested)
    throw new Error('Missing request');
  const clock = takeoverClock(requested.requestedAt);
  if (phase === ControlPhase.Pausing) {
    const input = { computerId: 'computer', podUid: 'pod', generation: 1,
      takeoverId: 'takeover', affectedTurnIds: ['first', 'second'] };
    const evidence = { bridgeEpoch: 'first-epoch', report: stopped(input) };
    await savePausing(test.store, test.silo, requested, requested.position, evidence);
  }
  const link = await test.connect();
  const stopDeadline = await test.startDeadline(link);
  await entered.promise;
  if (!deadlineWatching)
    await stopDeadline();
  try {
    clock.advance(elapsed);
    if (elapsed >= pauseDeadlineMs && deadlineWatching)
      await waitForControl(test.store, WorkStatus.Failed);
  } finally {
    release.resolve();
    await link.control.settled();
  }
  const expected = elapsed < pauseDeadlineMs ? ControlPhase.Paused : WorkStatus.Failed;
  await waitForControl(test.store, expected);
  clock.advance(60_000);
  await delay(300);
  await link.control.send();
  await link.control.settled();
  const sends = vi.spyOn(link.socket, 'send');
  const rebuilt = computerSummary.empty();
  const outcomes: string[] = [];
  for await (const row of test.store.readStream(computerSubject)) {
    computerSummary.add(rebuilt, row);
    if (row.event.type === TakeoverRecord.Paused || row.event.type === TakeoverRecord.Failed) {
      outcomes.push(row.event.type);
    }
  }
  assert.equal(sends.mock.calls.length, 0);
  assert.equal(stops, 1);
  assert.equal(rebuilt.control?.phase, expected);
  assert.deepEqual(outcomes, [`takeover.${expected}`]);
  await refusesLateWork(test.computer, link.socket);
  const renewal = expect(test.computer.channel.renew('thread-1'));
  await renewal.rejects.toThrow('Turn ended');
  assert.equal(test.computer.grants.size, 0);
}

it.each([
  [ControlPhase.Requested, pauseDeadlineMs, true],
  [ControlPhase.Pausing, pauseDeadlineMs - 1, true],
  [ControlPhase.Pausing, pauseDeadlineMs, true],
  [ControlPhase.Pausing, pauseDeadlineMs + 1, true],
  [ControlPhase.Pausing, pauseDeadlineMs, false],
] as const)(
  'enforces the deadline with held %s proof at %i ms and deadline watcher: %s', heldProofDeadline);

/** Race the failure and pause writes without extending the control deadline. */
async function racesConditionalOutcomes(pausedFirst: boolean)
{
  const entered = Promise.withResolvers<void>();
  const releaseProof = Promise.withResolvers<void>();

  /** Control when the supervisor can acknowledge a request to stop work. */
  async function stop(input: StopInput)
  {
    entered.resolve();
    await releaseProof.promise;
    return stopped(input, { quietProof: QuietProof.Complete });
  }
  const test = await setup(true, stop);
  await test.save();
  const requested = await readComputerControl(test.store, test.silo, 'assistant');
  if (!requested || requested.phase !== ControlPhase.Requested)
    throw new Error('Missing request');
  const clock = takeoverClock(requested.requestedAt);
  const input = { computerId: 'computer', podUid: 'pod', generation: 1,
    takeoverId: 'takeover', affectedTurnIds: ['first', 'second'] };
  const evidence = { bridgeEpoch: 'first-epoch', report: stopped(input) };
  await savePausing(test.store, test.silo, requested, requested.position, evidence);
  const paused = Promise.withResolvers<void>();
  const failed = Promise.withResolvers<void>();
  const releasePaused = Promise.withResolvers<void>();
  const releaseFailed = Promise.withResolvers<void>();
  const append = test.store.append.bind(test.store);

  /** Release each competing write in the order chosen by this test. */
  async function barrier(command: Parameters<typeof append>[0])
  {
    const event = eventType.parse(command.event);
    if (event.type === TakeoverRecord.Paused) {
      paused.resolve();
      await releasePaused.promise;
    }
    if (event.type === TakeoverRecord.Failed) {
      failed.resolve();
      await releaseFailed.promise;
    }
    return append(command);
  }
  const appendSpy = vi.spyOn(test.store, 'append');
  appendSpy.mockImplementation(barrier);
  const link = await test.connect();
  await test.startDeadline(link);
  await entered.promise;
  try {
    clock.advance(pauseDeadlineMs - 1);
    releaseProof.resolve();
    await paused.promise;
    clock.advance(pauseDeadlineMs);
    await failed.promise;
    if (pausedFirst) {
      releasePaused.resolve();
      await link.control.settled();
    }
    releaseFailed.resolve();
    await waitForControl(test.store, WorkStatus.Failed);
  } finally {
    releaseProof.resolve();
    releaseFailed.resolve();
    releasePaused.resolve();
    await link.control.settled();
  }
  const outcomes: string[] = [];
  for await (const row of test.store.readStream(computerSubject)) {
    if (row.event.type === TakeoverRecord.Paused || row.event.type === TakeoverRecord.Failed) {
      outcomes.push(row.event.type);
    }
  }
  assert.deepEqual(outcomes, [TakeoverRecord.Failed]);
}

it.each([false, true])(
  'keeps failure when conditional writes race; release paused first: %s',
  racesConditionalOutcomes);

/** Keep the original time limit when control moves to a new connection. */
async function reconnectKeepsDeadline()
{
  const entered = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  let hold = false;

  /** Control when the supervisor can acknowledge a request to stop work. */
  async function stop(input: StopInput)
  {
    if (hold) {
      entered.resolve();
      await release.promise;
    }
    return stopped(input);
  }
  const test = await setup(true, stop);
  await test.save();
  const requested = await readComputerControl(test.store, test.silo, 'assistant');
  if (!requested || requested.phase !== ControlPhase.Requested)
    throw new Error('Missing request');
  const clock = takeoverClock(requested.requestedAt);
  const first = await test.connect();
  await waitForControl(test.store, ControlPhase.Pausing);
  first.socket.terminate();
  await first.settled();
  clock.advance(15_000);
  hold = true;
  const reconnected = await test.connect();
  await test.startDeadline(reconnected);
  try {
    await entered.promise;
    clock.advance(pauseDeadlineMs, -60_000);
    await waitForControl(test.store, WorkStatus.Failed);
  } finally {
    release.resolve();
    await reconnected.control.settled();
  }
}

it('does not renew the original monotonic limit when the bridge reconnects',
  reconnectKeepsDeadline);

/** Deny active work while the store cannot record the control failure. */
async function outageKeepsActiveWorkDenied()
{
  const stopping = Promise.withResolvers<void>();
  const releaseStop = Promise.withResolvers<void>();
  const releaseReplay = Promise.withResolvers<void>();

  /** Control when the supervisor can acknowledge a request to stop work. */
  async function stop(input: StopInput)
  {
    stopping.resolve();
    await releaseStop.promise;
    return stopped(input);
  }
  const test = await setup(true, stop, true);
  assert.equal(test.computer.grants.has('thread-1'), true);
  await test.save();
  const requested = await readComputerControl(test.store, test.silo, 'assistant');
  if (!requested || requested.phase !== ControlPhase.Requested)
    throw new Error('Missing request');
  const clock = takeoverClock(requested.requestedAt);
  const head = test.store.head.bind(test.store);

  /** Hold the read until the test releases the pending replay. */
  async function holdReplay(...args: Parameters<typeof head>)
  {
    if (args.length === 0)
      await releaseReplay.promise;
    return head(...args);
  }
  const headSpy = vi.spyOn(test.store, 'head');
  headSpy.mockImplementation(holdReplay);
  const append = test.store.append.bind(test.store);
  const attempted = Promise.withResolvers<void>();
  let unavailable = true;

  /** Interrupt only the append that records the failed request. */
  async function failedAppend(command: Parameters<typeof append>[0])
  {
    const event = eventType.parse(command.event);
    if (unavailable && event.type === TakeoverRecord.Failed) {
      attempted.resolve();
      throw new Error('Event store unavailable');
    }
    return append(command);
  }
  const appendSpy = vi.spyOn(test.store, 'append');
  appendSpy.mockImplementation(failedAppend);
  const connecting = test.connect();
  await test.startDeadline(connecting);
  try {
    await stopping.promise;
    clock.advance(pauseDeadlineMs);
    await attempted.promise;
    assert.equal((await readComputerControl(test.store, test.silo, 'assistant'))?.phase,
      ControlPhase.Requested);
    const renewal = expect(test.computer.channel.renew('thread-1'));
    await renewal.rejects.toThrow('Turn ended');
    assert.equal(test.computer.grants.size, 0);
    unavailable = false;
    await waitForControl(test.store, WorkStatus.Failed);
  } finally {
    releaseStop.resolve();
    releaseReplay.resolve();
    const link = await connecting;
    link.socket.terminate();
    await link.settled();
  }
}

it('keeps an active turn renewal denied during failure append outage and then saves failure',
  outageKeepsActiveWorkDenied);

/** Refuse an expired acknowledgement before involving the supervisor. */
async function expiresBeforeStop()
{
  const stops: StopInput[] = [];

  /** Control when the supervisor can acknowledge a request to stop work. */
  function stop(input: StopInput)
  {
    stops.push(input);
    const proof = { quietProof: QuietProof.Complete };
    const report = stopped(input, proof);
    return Promise.resolve(report);
  }
  const test = await setup(false, stop);
  await test.save();
  const request = await readComputerControl(test.store, test.silo, 'assistant');
  if (!request || request.phase !== ControlPhase.Requested)
    throw new Error('Missing request');
  const link = await test.connect();
  const nowSpy = vi.spyOn(Date, 'now');
  nowSpy.mockReturnValue(Date.parse(request.requestedAt) + pauseDeadlineMs);
  link.control.receive(quiet());
  await link.control.settled();
  assert.deepEqual(stops, []);
  assert.equal((await readComputerControl(test.store, test.silo, 'assistant'))?.phase, WorkStatus.Failed);
}

it('expires an accepted receipt before calling root stop without a deadline watcher',
  expiresBeforeStop);

/** Hold approval notifications until the Computer receives the pause request. */
async function gatesBeforeApprovalWake(withIssuer: boolean)
{
  const test = await setup();
  const link = await test.connect(withIssuer);
  const approvalId = 'a'.repeat(64);
  await test.append(`approval-${approvalId}`, 'tool.approval_requested', {
    approvalId, assistantId: 'assistant', conversationId: 'chat', turnId: 'first',
    requesterId: 'alice', tool: 'write', serverId: 'fixture', connectionId: 'installed',
    toolRevision: approvalId, schemaDigest: approvalId, profile: 'none', policySequence: 0,
    digestVersion: 'lossless-json-v1', argumentsDigest: approvalId,
    expiresAt: '2099-01-01T00:00:00.000Z', stepUp: false,
    review: 'Saved conversation prose', reviewDigest: approvalId,
  });
  await test.append(`approval-${approvalId}`, 'approval.cancelled', { approvalId });
  await test.save();
  link.approvals.receive({ type: BridgeReply.Waiting, approvalId,
    conversationId: 'chat', turnId: 'first' });
  link.approvals.poll(await test.store.head());
  await link.approvals.settled();
  if (!withIssuer) {
    await delay(30);
    assert.deepEqual(test.frames.map(frameType), [SessionFrame.Resume]);
    assert.equal(link.approvals.size, 1);
    return;
  }

  /** Wait for an approval settlement on this connection. */
  function replied()
  {
    return test.frames.some(isSettlement);
  }

  /** Recognise the approval result independently of control requests. */
  function isSettlement(frame: GateFrame)
  {
    return frame.type === BridgeReply.Settled;
  }
  await until(replied);
  assert.deepEqual(test.frames.map(frameType), [SessionFrame.Resume, BridgeReply.Gate, BridgeReply.Settled]);
}

it.each([true, false])('requires local gate delivery before an approval wake (issuer: %s)',
  gatesBeforeApprovalWake);
