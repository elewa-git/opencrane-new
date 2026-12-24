/** @file Exercise the access checks required before a bridge can carry a turn. */
import { once } from 'node:events';
import type { EventPayload } from '@opencrane/events-definitions/types';
import { computerFrameSchema } from '@opencrane/conversations-frames';
import { socketInbox } from './support/sockets/socket-inbox.ts';
import { socketClose } from './support/sockets/socket-close.ts';
import { createServer } from 'node:http';

import { z } from 'zod';
import { setTimeout as delay } from 'node:timers/promises';
import { WebSocketServer, type WebSocket } from 'ws';
import { afterEach, expect, it, vi } from 'vitest';
import { natsFixture } from '@opencrane/event-store/testing';
import { computerTokenAudience } from '@opencrane/auth';
import { readComputerControl, computerSummary } from '@opencrane/auth/computer-summary';
import { databases, until } from '@opencrane/authz/testing';
import { envelope } from '@opencrane/event-store/model-event';
import { conversations, pgDb, ProjectionRunner } from '@opencrane/projections';
import { createLogger } from '@opencrane/observability';
import { fixture as computerFixture } from '../../computer/test/bridge/bridge-gate-fixture.ts';
import { requireBridgeGateAuthority } from '../../computer/test/server.ts';
import type { StopExecution, StopInput } from '@opencrane/computers';
import { SandboxClient } from '@opencrane/isolation';
import { connectBridge, watchBridges } from '../src/chat/bridge.ts';
import { takeoverClock, waitForControl } from './support/takeover-clock.ts';
import { assistantProcessor } from '../src/chat/bridge-poll.ts';
import { savePausing } from '@opencrane/computers-viewing/pausing';
import { readyBridgePass } from '../src/chat/bridge-control.ts';


const gateFields = z.object({ gate: z.json().optional() });
const gateFrame = computerFrameSchema.and(gateFields);
type GateFrame = z.output<typeof gateFrame>;

// Include deliberately malformed fields when checking that the computer refuses a receipt.
type ProofChanges = Record<string, z.core.util.JSONType>;

let cleanup = async () => {};
afterEach(async function closeFixture() {
  await cleanup();
  vi.restoreAllMocks();
});

async function setup(real = false, stopExecution?: StopExecution,
  active = false) {
  const nats = await natsFixture();
  const computer = await computerFixture();
  if (active) {
    computer.start('first');
    function running() { return computer.calls.includes('turn/start:thread-1'); }
    await until(running);
  }
  computer.socket.terminate();
  const server = createServer();
  const sockets = new WebSocketServer({ server });
  const { frames, receive } = socketInbox(gateFrame);
  const peers: WebSocket[] = [];
  function connected(peer: WebSocket) {
    peers.push(peer);
    peer.on('message', receive);
  }
  sockets.on('connection', connected);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('Missing port');
  const url = real ? computer.socket.url : `ws://127.0.0.1:${address.port}`;
  const options = { store: nats.store, silo: 'test', stopExecution };
  const input = { url, computerId: 'computer', assistantId: 'assistant', bearer: 'test' };
  const links: Awaited<ReturnType<typeof connectBridge>>[] = [];
  async function append(subject: string, type: string, data: EventPayload) {
    await nats.seed([envelope('test', subject, type, data)]);
  }
  cleanup = close;
  const ready = { computerId: 'computer', assistantId: 'assistant', generation: 1, podUid: 'pod' };
  await append('computer-assistant', 'computer.claimed', { computerId: 'computer',
    assistantId: 'assistant', generation: 1, tokenId: 'token:test' });
  await append('computer-assistant', 'computer.ready', ready);
  await append('member-alice', 'member.joined', { memberId: 'alice', role: 'member',
    email: 'alice@example.test', displayName: 'Alice', invitationId: 'invite' });
  const intent = { ...ready, conversationId: 'chat', requesterId: 'alice',
    requesterEventId: 'first', takeoverId: 'takeover', leaseId: 'takeover',
    affectedTurnIds: ['second', 'first'], reason: 'requester_requested' };
  async function save(changes: { affectedTurnIds?: string[] } = {}) {
    await append('computer-assistant', 'takeover.requested', { ...intent, ...changes });
  }
  async function connect(withIssuer = true) {
    const issuer = withIssuer ? computer.issuer : undefined;
    const link = await connectBridge(options, input, issuer);
    links.push(link);
    return link;
  }
  const watchers: (() => Promise<void>)[] = [];
  async function startDeadline(link: ReturnType<typeof connectBridge>
    | Awaited<ReturnType<typeof connectBridge>>) {
    const dbs = await databases();
    const db = pgDb(dbs.queue);
    async function connection() {
      const connected = await link;
      return { ...connected, connectionId: 1 };
    }
    function connectionId() { return 1; }
    const logger = createLogger('deadline-test');
    const watchOptions = { ...options, db };
    const refused = new Set<string>();
    const processor = assistantProcessor(watchOptions, computer.issuer, refused,
      connection, connectionId, logger);
    const createdAt = new Date().toISOString();
    const session = { conversationId: 'chat', assistantId: 'assistant',
      createdBy: 'alice', mode: 'agent_session' as const, assistantKind: 'personal' as const,
      createdAt };
    processor.forgetMissing([session]);
    const abort = new AbortController();
    const watching = processor.watchControls(abort.signal);
    let stopped = false;
    async function stop() {
      if (stopped) return;
      stopped = true;
      abort.abort();
      await watching;
      await dbs.close();
    }
    watchers.push(stop);
    return stop;
  }
  async function close() {
    for (const stop of watchers) await stop();
    computer.finish('thread-1');
    for (const link of links) {
      link.socket.terminate();
      await link.settled();
    }
    for (const peer of peers) peer.terminate();
    sockets.close();
    server.close();
    await computer.close();
    await nats.close();
  }
  cleanup = close;
  return { ...options, computer, frames, peers, ready, append, save, connect, startDeadline, close, url };
}

function quiet(changes: ProofChanges = {}) {
  return { type: 'bridge_quiet', takeoverId: 'takeover', generation: 1,
    affectedTurnIds: ['first', 'second'], epoch: 'first-epoch', interruptedTurnIds: ['first'],
    preparingTurnIds: [], runningTurnIds: [], loadedThreadIds: [], heldApprovalIds: [],
    executorProof: 'unavailable', browserProof: 'unavailable', ...changes };
}
function isGate(frame: GateFrame) { return frame.type === 'bridge_gate'; }
function frameType(frame: GateFrame) { return frame.type; }

async function realReceipt() {
  const test = await setup(true);
  const link = await test.connect();
  await test.save();
  const before = await test.store.head('computer-assistant');
  const start = performance.now();
  await link.control.send();
  function received() { return link.control.receipt?.type === 'bridge_quiet'; }
  await until(received, 2000);
  expect(performance.now() - start).toBeLessThan(2000);
  expect(link.control.receipt).toMatchObject({ type: 'bridge_quiet',
    affectedTurnIds: ['first', 'second'], executorProof: 'unavailable', browserProof: 'unavailable' });
  expect(link.rejection).toBeUndefined();
  expect(await test.store.head('computer-assistant')).toBe(before);
}
it('delivers saved intent on a connected real computer and accepts its quiet receipt', realReceipt);

async function firstOnReconnect() {
  const test = await setup();
  await test.save();
  for (let attempt = 0; attempt < 2; attempt++) {
    test.frames.length = 0;
    const link = await test.connect();
    await test.save();
    await link.control.send();
    function resumed() { return test.frames.length >= 2; }
    await until(resumed);
    expect(test.frames[0]?.type).toBe('bridge_gate');
    expect(test.frames[1]?.type).toBe('resume');
    const gates = test.frames.filter(isGate);
    expect(gates.length).toBe(1);
    const binding = requireBridgeGateAuthority(test.frames[0]?.gate, test.computer.gateIdentity);
    expect(binding).toEqual({ takeoverId: 'takeover', generation: 1,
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
async function refusesReceipt(changes: ProofChanges, previous = false, saved = true) {
  const test = await setup();
  if (saved) await test.save();
  const before = await test.store.head('computer-assistant');
  const link = await test.connect();
  const peer = test.peers[0]!;
  if (previous) {
    peer.send(JSON.stringify(quiet()));
    function received() { return link.control.receipt !== undefined; }
    await until(received);
  }
  const closed = socketClose(peer);
  peer.send(JSON.stringify(quiet(changes)));
  const [code, reason] = await closed;
  expect(code).toBe(1008);
  expect(String(reason)).toBe('Invalid bridge receipt');
  expect(link.control.receipt).toBeUndefined();
  expect(await test.store.head('computer-assistant')).toBe(before);
}
async function forgedReceipt(changes: ProofChanges) {
  await refusesReceipt(changes);
}
it.each(invalidReceipts)('refuses a forged receipt %j without saving it', forgedReceipt);
it('refuses a receipt without a gate', async function noGate() {
  await refusesReceipt({}, false, false);
});
it.each(['second-epoch', 'replaced-epoch'])('refuses a changed epoch %s',
  async function changedEpoch(epoch) { await refusesReceipt({ epoch }, true); });

async function unavailable() {
  const test = await setup();
  await test.save();
  const link = await test.connect();
  const receipt = { type: 'bridge_unavailable', takeoverId: 'takeover', generation: 1,
    affectedTurnIds: ['first', 'second'], epoch: 'unavailable-epoch' };
  test.peers[0]!.send(JSON.stringify(receipt));
  function received() { return link.control.receipt !== undefined; }
  await until(received);
  expect(link.control.receipt).toEqual(receipt);
}
it('keeps an unavailable receipt only on its link', unavailable);

async function skipsGate(cause: string) {
  const test = await setup();
  await test.save();
  if (cause === 'member') {
    await test.append('member-alice', 'member.removed', { memberId: 'alice', removedBy: 'owner' });
  }
  if (cause === 'generation' || cause === 'podUid') {
    const change = cause === 'generation' ? { generation: 2 } : { podUid: 'replacement' };
    await test.append('computer-assistant', 'computer.ready', { ...test.ready, ...change });
  }
  if (cause === 'turns') {
    const affectedTurnIds: string[] = [];
    for (let index = 0; index < 65; index++) affectedTurnIds.push(`turn-${index}`);
    await test.save({ affectedTurnIds });
  }
  if (cause === 'unverified') {
    await test.append('computer-assistant', 'takeover.started', {
      assistantId: 'assistant', computerId: 'computer', requestedBy: 'alice' });
  }
  const link = await test.connect(cause !== 'issuer');
  await link.control.send();
  function resumed() { return test.frames.length > 0; }
  await until(resumed);
  const types = test.frames.map(frameType);
  expect(types).toEqual(['resume']);
}
it.each(['issuer', 'member', 'generation', 'podUid', 'turns', 'unverified'])(
  'sends resume without a gate after %s refusal', skipsGate);

async function watchesIdle(mode: string) {
  const test = await setup();
  const dbs = await databases();
  const db = pgDb(dbs.queue);
  const logger = createLogger('gate-test', { level: 'silent' });
  const runner = new ProjectionRunner(db, test.store, logger);
  await test.append('assistant-assistant', 'assistant.created', {
    assistantId: 'assistant', ownerId: 'alice', kind: 'personal' });
  await test.append('conversation-chat', 'conversation.created', {
    conversationId: 'chat', assistantId: 'assistant', createdBy: 'alice', mode: 'agent_session' });
  await runner.initialise(conversations);
  await runner.run(conversations);
  const kube = new SandboxClient('http://unused', 'test', 'http://unused', 'http://unused');
  vi.spyOn(kube, 'credentials').mockResolvedValue(undefined);
  const stop = new AbortController();
  if (mode === 'connected' || mode === 'suspended') {

    const encrypted = ({ utterance: 'Hello' });
    await test.append('conversation-chat', 'message.posted', { conversationId: 'chat',
      authorId: 'alice', authorKind: 'human', contentType: 'text', ...encrypted });
  }
  if (mode !== 'connected') await test.save();
  if (mode === 'unverified') {
    await test.append('computer-assistant', 'takeover.started', {
      assistantId: 'assistant', computerId: 'computer', requestedBy: 'alice' });
  }
  if (mode === 'suspended') {
    await test.append('computer-assistant', 'computer.suspended', {
      computerId: 'computer', assistantId: 'assistant' });
  }
  const work = watchBridges({ ...test, db }, test.computer.issuer, kube, test.url, stop.signal, logger);
  try {
    if (mode === 'suspended' || mode === 'unverified') {
      const before = await test.store.head('computer-assistant');
      await delay(750);
      expect(test.peers).toHaveLength(0);
      expect(await test.store.head('computer-assistant')).toBe(before);
      return;
    }
    if (mode === 'connected') {
      function resumed() { return test.frames.length > 0; }
      await until(resumed, 2000);
      expect(test.frames[0]?.type).toBe('resume');
      await test.save();
    }
    function gated() { return test.frames.some(isGate); }
    const start = performance.now();
    await until(gated, 2000);
    expect(performance.now() - start).toBeLessThan(2000);
    if (mode === 'connected') return;
    expect(test.frames[0]?.type).toBe('bridge_gate');
    const peer = test.peers[0]!;
    peer.close(mode === 'refused' ? 1008 : 1000, 'Computer refused');
    await delay(750);
    if (mode === 'refused') expect(test.peers).toHaveLength(1);
    else expect(test.peers).toHaveLength(2);
  } finally {
    stop.abort();
    await work;
    await dbs.close();
  }
}
it.each(['idle', 'connected', 'refused', 'suspended', 'unverified'])(
  'polls saved control intent with a %s computer', watchesIdle);

async function legacyReady() {
  const test = await setup();
  const identity = { computerId: 'computer', assistantId: 'assistant' };
  await test.append('computer-assistant', 'computer.ready', identity);
  const before = await test.store.head('computer-assistant');
  const pass = await readyBridgePass(test, identity, test.computer.issuer);
  const claims = await test.computer.issuer.verify(pass.value, computerTokenAudience);
  expect(claims['generation']).toBe(1);
  expect(await test.store.head('computer-assistant')).toBe(before);
}
it('keeps legacy ready connections working without waking or writing', legacyReady);

async function gateDuringSlowChat(connected: boolean) {
  const test = await setup();
  const dbs = await databases();
  const db = pgDb(dbs.queue);
  const logger = createLogger('gate-test', { level: 'silent' });
  const runner = new ProjectionRunner(db, test.store, logger);
  await test.append('assistant-assistant', 'assistant.created', {
    assistantId: 'assistant', ownerId: 'alice', kind: 'personal' });
  await test.append('conversation-chat', 'conversation.created', {
    conversationId: 'chat', assistantId: 'assistant', createdBy: 'alice', mode: 'agent_session' });
  await runner.initialise(conversations);
  await runner.run(conversations);
  const kube = new SandboxClient('http://unused', 'test', 'http://unused', 'http://unused');
  vi.spyOn(kube, 'credentials').mockResolvedValue(undefined);
  const stop = new AbortController();
  const reading = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  const readStream = test.store.readStream.bind(test.store);
  async function* holdChat(...args: Parameters<typeof readStream>) {
    if (args[0] === 'conversation-chat') {
      reading.resolve();
      await release.promise;
    }
    yield* readStream(...args);
  }
  if (connected) {

    const encrypted = ({ utterance: 'Hello' });
    await test.append('conversation-chat', 'message.posted', { conversationId: 'chat',
      authorId: 'alice', authorKind: 'human', contentType: 'text', ...encrypted });
  } else {
    vi.spyOn(test.store, 'readStream').mockImplementation(holdChat);
  }
  const work = watchBridges({ ...test, db }, test.computer.issuer, kube, test.url, stop.signal, logger);
  let holdUntil = 0;
  try {
    if (connected) {
      function resumed() { return test.frames.some(isResume); }
      await until(resumed, 2000);
      vi.spyOn(test.store, 'readStream').mockImplementation(holdChat);
      await test.append('conversation-chat', 'agent.turn_stop_requested', {
        conversationId: 'chat', turnId: 'first', requestedBy: 'alice' });
    }
    await reading.promise;
    await test.save({ affectedTurnIds: [] });
    const start = performance.now();
    holdUntil = start + 2300;
    function gated() { return test.frames.some(isGate); }
    await until(gated, 2000);
    expect(performance.now() - start).toBeLessThan(2000);
    const gate = test.frames.find(isGate);
    const binding = requireBridgeGateAuthority(gate?.gate, test.computer.gateIdentity);
    expect(binding).toEqual({ takeoverId: 'takeover', generation: 1, affectedTurnIds: [] });
    expect(test.frames.filter(isGate)).toHaveLength(1);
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

function isResume(frame: GateFrame) { return frame.type === 'resume'; }

async function gateDuringReplay(savedBefore: boolean) {
  const test = await setup();
  if (savedBefore) await test.save();
  const reading = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  const subscribe = test.store.subscribe.bind(test.store);
  async function* holdReplay(...args: Parameters<typeof subscribe>) {
    reading.resolve();
    await release.promise;
    yield* subscribe(...args);
  }
  vi.spyOn(test.store, 'subscribe').mockImplementation(holdReplay);
  const connecting = test.connect();
  try {
    await reading.promise;
    if (!savedBefore) await test.save();
    function gated() { return test.frames.some(isGate); }
    await until(gated, 500);
    expect(test.frames.map(frameType)).toEqual(['bridge_gate']);
    const binding = requireBridgeGateAuthority(test.frames[0]?.gate, test.computer.gateIdentity);
    expect(binding).toEqual({ takeoverId: 'takeover', generation: 1,
      affectedTurnIds: ['first', 'second'] });
  } finally {
    release.resolve();
    await connecting;
  }
  function resumed() { return test.frames.some(isResume); }
  await until(resumed);
  expect(test.frames.map(frameType)).toEqual(['bridge_gate', 'resume']);
}
it.each([true, false])('sends the gate before report replay finishes, intent saved before: %s',
  gateDuringReplay);

async function gateAfterTurnCloses() {
  const test = await setup();
  await test.save();
  const sign = test.computer.issuer.takeoverGate.bind(test.computer.issuer);
  let changed = false;
  async function closeDuringSigning(...args: Parameters<typeof sign>) {
    const issued = await sign(...args);
    if (!changed) {
      changed = true;
      await test.append('computer-assistant', 'computer.turn_closed', {
        computerId: 'computer', assistantId: 'assistant', conversationId: 'chat',
        turnId: 'first', requesterId: 'alice', task: 'chat_turn', status: 'completed' });
    }
    return issued;
  }
  vi.spyOn(test.computer.issuer, 'takeoverGate').mockImplementation(closeDuringSigning);
  await test.connect();
  function resumed() { return test.frames.some(isResume); }
  await until(resumed, 2000);
  expect(changed).toBe(true);
  expect(test.frames.map(frameType)).toEqual(['bridge_gate', 'resume']);
  const binding = requireBridgeGateAuthority(test.frames[0]?.gate, test.computer.gateIdentity);
  expect(binding).toEqual({ takeoverId: 'takeover', generation: 1,
    affectedTurnIds: ['first', 'second'] });
}
it('retries unchanged control after a turn closes during signing, before sending resume',
  gateAfterTurnCloses);

async function gateSigningDuringReplay() {
  const test = await setup();
  const replaying = Promise.withResolvers<void>();
  const replayRelease = Promise.withResolvers<void>();
  const signing = Promise.withResolvers<void>();
  const signRelease = Promise.withResolvers<void>();
  const subscribe = test.store.subscribe.bind(test.store);
  async function* holdReplay(...args: Parameters<typeof subscribe>) {
    replaying.resolve();
    await replayRelease.promise;
    yield* subscribe(...args);
  }
  vi.spyOn(test.store, 'subscribe').mockImplementation(holdReplay);
  const sign = test.computer.issuer.takeoverGate.bind(test.computer.issuer);
  async function holdSigning(...args: Parameters<typeof sign>) {
    signing.resolve();
    await signRelease.promise;
    return sign(...args);
  }
  const signer = vi.spyOn(test.computer.issuer, 'takeoverGate').mockImplementation(holdSigning);
  const connecting = test.connect();
  try {
    await replaying.promise;
    await test.save();
    await signing.promise;
    replayRelease.resolve();
    // Let replay and another timer check finish while signing is still held.
    await delay(350);
    expect(test.frames).toEqual([]);
    expect(signer).toHaveBeenCalledTimes(1);
  } finally {
    replayRelease.resolve();
    signRelease.resolve();
    await connecting;
  }
  function resumed() { return test.frames.some(isResume); }
  await until(resumed, 2000);
  expect(test.frames.map(frameType)).toEqual(['bridge_gate', 'resume']);
  requireBridgeGateAuthority(test.frames[0]?.gate, test.computer.gateIdentity);
}
it('waits for one in-flight gate when intent arrives during report replay',
  gateSigningDuringReplay);

async function savesPausing(phase: 'pausing' | 'paused') {
  const stops: StopInput[] = [];
  function stopExecution(input: StopInput) {
    stops.push(input);
    const { computerId: _computer, ...binding } = input;
    const receipt = { kind: 'executor_stop', ...binding, epoch: 'supervisor-epoch',
      executionQuiet: true, executionInventory: [], desktopInventory: [],
      quietProof: phase === 'paused' ? 'complete' : 'unavailable',
      controlEnabled: false };
    return Promise.resolve(receipt);
  }
  const test = await setup(true, stopExecution);
  await test.save();
  const link = await test.connect();
  async function pausing() {
    const control = await readComputerControl(test.store, test.silo, 'assistant');
    await link.control.send();
    return control?.phase === phase;
  }
  await until(pausing, 2000);
  expect(stops[0]).toEqual({ computerId: 'computer', podUid: 'pod', generation: 1,
    takeoverId: 'takeover', affectedTurnIds: ['first', 'second'] });
  await link.control.send();
  const rebuilt = computerSummary.empty();
  const types: string[] = [];
  for await (const row of test.store.readStream('computer-assistant')) {
    computerSummary.add(rebuilt, row);
    types.push(row.event.type);
  }
  expect(rebuilt.control?.phase).toBe(phase);
  const expected = ['computer.claimed', 'computer.ready', 'takeover.requested', 'takeover.pausing'];
  if (phase === 'paused') expected.push('takeover.paused');
  expect(types).toEqual(expected);
  await refusesLateWork(test.computer, link.socket);
}
it.each(['pausing', 'paused'] as const)('saves %s from bound proof and replays without effects',
  savesPausing);

const badStops = [
  {}, { podUid: 'other' }, { generation: 2 }, { takeoverId: 'other' },
  { affectedTurnIds: [] }, { epoch: '' }, { executionQuiet: false },
  { executionInventory: ['process'] }, { quietProof: 'partial' },
  { controlEnabled: true }, { rawOutput: 'protected-process' },
];
function stopped(input: StopInput, changes: ProofChanges = {}) {
  const { computerId: _computer, ...binding } = input;
  return { kind: 'executor_stop', ...binding, epoch: 'supervisor-epoch',
    executionQuiet: true, executionInventory: [], desktopInventory: [], quietProof: 'unavailable',
    controlEnabled: false, ...changes };
}
async function refusesStop(changes: ProofChanges) {
  const completed = Promise.withResolvers<void>();
  function stop(input: StopInput) {
    completed.resolve();
    if (Object.keys(changes).length === 0) return Promise.resolve({});
    return Promise.resolve(stopped(input, changes));
  }
  const test = await setup(true, stop);
  await test.save();
  const before = await test.store.head('computer-assistant');
  const link = await test.connect();
  await completed.promise;
  await link.control.settled();
  expect(await test.store.head('computer-assistant')).toBe(before);
  expect(await readComputerControl(test.store, test.silo, 'assistant'))
    .toMatchObject({ phase: 'requested' });
}
it.each(badStops)('keeps requested after an empty or forged supervisor result %j', refusesStop);

async function recoversTransition(fault: string, phase = 'pausing') {
  const stopping = Promise.withResolvers<void>();
  const appendInterrupted = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  let first = true;
  async function stop(input: StopInput) {
    stopping.resolve();
    await release.promise;
    if (first && fault === 'stop') {
      first = false;
      throw new Error('protected-process');
    }
    const quietProof = phase === 'paused' ? 'complete' : 'unavailable';
    return stopped(input, { quietProof });
  }
  const test = await setup(true, stop);
  await test.save();
  const before = await test.store.head('computer-assistant');
  const append = test.store.append.bind(test.store);
  const eventType = z.object({ type: z.string() });
  async function interruptedAppend(...args: Parameters<typeof append>) {
    const event = eventType.parse(args[0].event);
    if (first && event.type === `takeover.${phase}`) {
      if (fault === 'after') await append(...args);
      appendInterrupted.resolve();
      throw new Error('Lost append reply');
    }
    return append(...args);
  }
  if (fault === 'before' || fault === 'after') {
    vi.spyOn(test.store, 'append').mockImplementation(interruptedAppend);
  }
  const link = await test.connect();
  await stopping.promise;
  if (fault === 'changed') {
    await test.append('computer-assistant', 'computer.turn_closed', {
      computerId: 'computer', assistantId: 'assistant', conversationId: 'chat',
      turnId: 'first', requesterId: 'alice', task: 'chat_turn', status: 'completed' });
  }
  release.resolve();
  await link.control.settled();
  if (phase === 'paused') {
    function quietReceived() { return link.control.receipt?.type === 'bridge_quiet'; }
    await until(quietReceived);
    await link.control.send();
    await link.control.settled();
    await appendInterrupted.promise;
  }
  const expected = before + Number(phase === 'paused') + Number(fault === 'changed' || fault === 'after');
  expect(await test.store.head('computer-assistant')).toBe(expected);
  link.socket.terminate();
  await link.settled();
  first = false;
  const reconnected = await test.connect();
  async function pausing() {
    const control = await readComputerControl(test.store, test.silo, 'assistant');
    await reconnected.control.send();
    return control?.phase === phase;
  }
  await until(pausing);
  await reconnected.control.settled();
  const transitions: string[] = [];
  for await (const row of test.store.readStream('computer-assistant')) {
    if (row.event.type.startsWith('takeover.')) transitions.push(row.event.type);
  }
  const expectedTransitions = ['takeover.requested', 'takeover.pausing'];
  if (phase === 'paused') expectedTransitions.push('takeover.paused');
  expect(transitions).toEqual(expectedTransitions);
  await refusesLateWork(test.computer, reconnected.socket);
}
it.each(['before', 'after', 'changed', 'stop'])(
  'recovers one pausing transition after %s interruption without admitting work', recoversTransition);

async function refusesLateWork(computer: Awaited<ReturnType<typeof computerFixture>>,
  socket: WebSocket) {
  const turn = { type: 'turn', id: 'late', conversationId: 'late', assistantId: 'assistant',
    executionMode: 'memory_free', text: 'Hello', token: 'initial', expiresAt: Date.now() + 60_000 };
  socket.send(JSON.stringify(turn));
  await computer.flush(socket);
  expect(computer.calls.some(isThreadStart)).toBe(false);
  expect(computer.grants.size).toBe(0);
}
function isThreadStart(method: string) { return method.startsWith('thread/start:'); }

async function stopsBeforeResume() {
  const stops: StopInput[] = [];
  const releaseStop = Promise.withResolvers<void>();
  let replayRelease = Promise.withResolvers<void>();
  let replayEntered = Promise.withResolvers<void>();
  let replayHeld = false;
  async function stop(input: StopInput) {
    stops.push(input);
    await releaseStop.promise;
    return stopped(input);
  }
  const test = await setup(true, stop, true);
  const start = performance.now();
  await test.save();
  const head = test.store.head.bind(test.store);
  async function holdReportPosition(...args: Parameters<typeof head>) {
    if (args.length === 0 && !replayHeld) {
      replayHeld = true;
      replayEntered.resolve();
      await replayRelease.promise;
    }
    return head(...args);
  }
  vi.spyOn(test.store, 'head').mockImplementation(holdReportPosition);
  // Advance only interval retries; keep the two-second deadline and service timers real.
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
  const connecting = test.connect();
  try {
    function stopping() { return stops.length > 0; }
    await until(stopping, 2000);
    expect(performance.now() - start).toBeLessThan(2000);
    await replayEntered.promise;
    expect(test.computer.calls).toContain('turn/interrupt:thread-1');
    expect(await readComputerControl(test.store, test.silo, 'assistant'))
      .toMatchObject({ phase: 'requested' });
    // Force timer retries while the root stop is pending to check that they share one call.
    await vi.advanceTimersByTimeAsync(750);
    expect(stops).toHaveLength(1);
    releaseStop.resolve();
    async function pausing() {
      const control = await readComputerControl(test.store, test.silo, 'assistant');
      return control?.phase === 'pausing';
    }
    await until(pausing, 2000);
    expect(stops).toEqual([{ computerId: 'computer', podUid: 'pod', generation: 1,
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
    expect(stops).toHaveLength(1);
    // Delay the terminal notification until the new connection is waiting to resume.
    test.computer.finish('thread-1');
    function stoppedAgain() { return stops.length > 1; }
    await until(stoppedAgain, 2000);
    expect(stops.length).toBeGreaterThan(1);
    expect(await readComputerControl(test.store, test.silo, 'assistant'))
      .toMatchObject({ phase: 'pausing' });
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
async function refusesAcceptance(changes: ProofChanges, saved = true) {
  const stops: StopInput[] = [];
  function stop(input: StopInput) {
    stops.push(input);
    return Promise.resolve(stopped(input));
  }
  const test = await setup(false, stop);
  if (saved) await test.save();
  const before = await test.store.head('computer-assistant');
  const link = await test.connect();
  const peer = test.peers[0]!;
  const closed = socketClose(peer);
  const receipt = { type: 'bridge_gated', takeoverId: 'takeover', generation: 1,
    affectedTurnIds: ['first', 'second'], epoch: 'old-epoch', ...changes };
  peer.send(JSON.stringify(receipt));
  const [code, reason] = await closed;
  expect(code).toBe(1008);
  expect(String(reason)).toBe('Invalid bridge receipt');
  await link.control.settled();
  expect(stops).toEqual([]);
  expect(await test.store.head('computer-assistant')).toBe(before);
}
async function forgedAcceptance(changes: ProofChanges) {
  await refusesAcceptance(changes);
}
it.each(badAcceptances)('refuses a forged or old acceptance %j before root stop',
  forgedAcceptance);
it('refuses a replayed acceptance on a connection without saved intent',
  async function replayedAcceptance() { await refusesAcceptance({}, false); });

async function recoversPaused(fault: string) {
  await recoversTransition(fault, 'paused');
}
it.each(['before', 'after'])('recovers one paused event after %s append interruption',
  recoversPaused);

async function requiresCurrentQuiet(changes: ProofChanges | undefined) {
  function stop(input: StopInput) {
    return Promise.resolve(stopped(input, { quietProof: 'complete' }));
  }
  const test = await setup(false, stop);
  await test.save();
  const pausing = {
    ...test.ready, takeoverId: 'takeover', affectedTurnIds: ['first', 'second'],
    bridgeEpoch: 'first-epoch', supervisorEpoch: 'supervisor-epoch',
    executionProof: 'exited', quietProof: 'unavailable',
  };
  await test.append('computer-assistant', 'takeover.pausing', pausing);
  const position = await test.store.head('computer-assistant');
  const link = await test.connect();
  const acceptance = { type: 'bridge_gated', takeoverId: 'takeover', generation: 1,
    affectedTurnIds: ['first', 'second'], epoch: 'first-epoch' };
  link.control.receive(acceptance);
  await link.control.settled();
  if (changes) link.control.receive(quiet(changes));
  await link.control.settled();
  expect(await test.store.head('computer-assistant')).toBe(position);
}
it.each([undefined, { epoch: 'old-epoch' }, { preparingTurnIds: ['first'] },
  { runningTurnIds: ['first'] }, { loadedThreadIds: ['thread'] }, { heldApprovalIds: ['hold'] }])(
  'requires current empty bridge proof before complete root proof %j', requiresCurrentQuiet);

async function heldProofDeadline(phase: 'requested' | 'pausing', elapsed: number,
  deadlineWatching = true) {
  let stops = 0;
  const entered = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  async function stop(input: StopInput) {
    stops++;
    entered.resolve();
    await release.promise;
    return stopped(input, { quietProof: 'complete' });
  }
  const test = await setup(true, stop);
  await test.save();
  const requested = await readComputerControl(test.store, test.silo, 'assistant');
  if (!requested || requested.phase !== 'requested') throw new Error('Missing request');
  const clock = takeoverClock(requested.requestedAt);
  if (phase === 'pausing') {
    const input = { computerId: 'computer', podUid: 'pod', generation: 1,
      takeoverId: 'takeover', affectedTurnIds: ['first', 'second'] };
    const evidence = { bridgeEpoch: 'first-epoch', report: stopped(input) };
    await savePausing(test.store, test.silo, requested, requested.position, evidence);
  }
  const link = await test.connect();
  const stopDeadline = await test.startDeadline(link);
  await entered.promise;
  if (!deadlineWatching) await stopDeadline();
  try {
    clock.advance(elapsed);
    if (elapsed >= 30_000 && deadlineWatching) await waitForControl(test.store, 'failed');
  } finally {
    release.resolve();
    await link.control.settled();
  }
  const expected = elapsed < 30_000 ? 'paused' : 'failed';
  await waitForControl(test.store, expected);
  clock.advance(60_000);
  await delay(300);
  await link.control.send();
  await link.control.settled();
  const sends = vi.spyOn(link.socket, 'send');
  const rebuilt = computerSummary.empty();
  const outcomes: string[] = [];
  for await (const row of test.store.readStream('computer-assistant')) {
    computerSummary.add(rebuilt, row);
    if (row.event.type === 'takeover.paused' || row.event.type === 'takeover.failed') {
      outcomes.push(row.event.type);
    }
  }
  expect(sends).not.toHaveBeenCalled();
  expect(stops).toBe(1);
  expect(rebuilt.control?.phase).toBe(expected);
  expect(outcomes).toEqual([`takeover.${expected}`]);
  await refusesLateWork(test.computer, link.socket);
  await expect(test.computer.channel.renew('thread-1')).rejects.toThrow('Turn ended');
  expect(test.computer.grants.size).toBe(0);
}
it.each([['requested', 30_000, true], ['pausing', 29_999, true], ['pausing', 30_000, true],
  ['pausing', 30_001, true], ['pausing', 30_000, false]] as const)(
  'enforces the deadline with held %s proof at %i ms and deadline watcher: %s', heldProofDeadline);

async function racesConditionalOutcomes(pausedFirst: boolean) {
  const entered = Promise.withResolvers<void>();
  const releaseProof = Promise.withResolvers<void>();
  async function stop(input: StopInput) {
    entered.resolve();
    await releaseProof.promise;
    return stopped(input, { quietProof: 'complete' });
  }
  const test = await setup(true, stop);
  await test.save();
  const requested = await readComputerControl(test.store, test.silo, 'assistant');
  if (!requested || requested.phase !== 'requested') throw new Error('Missing request');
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
  async function barrier(command: Parameters<typeof append>[0]) {
    const event = z.object({ type: z.string() }).parse(command.event);
    if (event.type === 'takeover.paused') {
      paused.resolve();
      await releasePaused.promise;
    }
    if (event.type === 'takeover.failed') {
      failed.resolve();
      await releaseFailed.promise;
    }
    return append(command);
  }
  vi.spyOn(test.store, 'append').mockImplementation(barrier);
  const link = await test.connect();
  await test.startDeadline(link);
  await entered.promise;
  try {
    clock.advance(29_999);
    releaseProof.resolve();
    await paused.promise;
    clock.advance(30_000);
    await failed.promise;
    if (pausedFirst) {
      releasePaused.resolve();
      await link.control.settled();
    }
    releaseFailed.resolve();
    await waitForControl(test.store, 'failed');
  } finally {
    releaseProof.resolve();
    releaseFailed.resolve();
    releasePaused.resolve();
    await link.control.settled();
  }
  const outcomes: string[] = [];
  for await (const row of test.store.readStream('computer-assistant')) {
    if (row.event.type === 'takeover.paused' || row.event.type === 'takeover.failed') {
      outcomes.push(row.event.type);
    }
  }
  expect(outcomes).toEqual(['takeover.failed']);
}
it.each([false, true])(
  'keeps failure when conditional writes race; release paused first: %s',
  racesConditionalOutcomes);

async function reconnectKeepsDeadline() {
  const entered = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  let hold = false;
  async function stop(input: StopInput) {
    if (hold) {
      entered.resolve();
      await release.promise;
    }
    return stopped(input);
  }
  const test = await setup(true, stop);
  await test.save();
  const requested = await readComputerControl(test.store, test.silo, 'assistant');
  if (!requested || requested.phase !== 'requested') throw new Error('Missing request');
  const clock = takeoverClock(requested.requestedAt);
  const first = await test.connect();
  await waitForControl(test.store, 'pausing');
  first.socket.terminate();
  await first.settled();
  clock.advance(15_000);
  hold = true;
  const reconnected = await test.connect();
  await test.startDeadline(reconnected);
  try {
    await entered.promise;
    clock.advance(30_000, -60_000);
    await waitForControl(test.store, 'failed');
  } finally {
    release.resolve();
    await reconnected.control.settled();
  }
}
it('does not renew the original monotonic limit when the bridge reconnects',
  reconnectKeepsDeadline);

async function outageKeepsActiveWorkDenied() {
  const stopping = Promise.withResolvers<void>();
  const releaseStop = Promise.withResolvers<void>();
  const releaseReplay = Promise.withResolvers<void>();
  async function stop(input: StopInput) {
    stopping.resolve();
    await releaseStop.promise;
    return stopped(input);
  }
  const test = await setup(true, stop, true);
  expect(test.computer.grants.has('thread-1')).toBe(true);
  await test.save();
  const requested = await readComputerControl(test.store, test.silo, 'assistant');
  if (!requested || requested.phase !== 'requested') throw new Error('Missing request');
  const clock = takeoverClock(requested.requestedAt);
  const head = test.store.head.bind(test.store);
  async function holdReplay(...args: Parameters<typeof head>) {
    if (args.length === 0) await releaseReplay.promise;
    return head(...args);
  }
  vi.spyOn(test.store, 'head').mockImplementation(holdReplay);
  const append = test.store.append.bind(test.store);
  const attempted = Promise.withResolvers<void>();
  let unavailable = true;
  async function failedAppend(command: Parameters<typeof append>[0]) {
    const event = z.object({ type: z.string() }).parse(command.event);
    if (unavailable && event.type === 'takeover.failed') {
      attempted.resolve();
      throw new Error('Event store unavailable');
    }
    return append(command);
  }
  vi.spyOn(test.store, 'append').mockImplementation(failedAppend);
  const connecting = test.connect();
  await test.startDeadline(connecting);
  try {
    await stopping.promise;
    clock.advance(30_000);
    await attempted.promise;
    expect((await readComputerControl(test.store, test.silo, 'assistant'))?.phase)
      .toBe('requested');
    await expect(test.computer.channel.renew('thread-1')).rejects.toThrow('Turn ended');
    expect(test.computer.grants.size).toBe(0);
    unavailable = false;
    await waitForControl(test.store, 'failed');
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

async function expiresBeforeStop() {
  const stops: StopInput[] = [];
  function stop(input: StopInput) {
    stops.push(input);
    const proof = { quietProof: 'complete' };
    const report = stopped(input, proof);
    return Promise.resolve(report);
  }
  const test = await setup(false, stop);
  await test.save();
  const request = await readComputerControl(test.store, test.silo, 'assistant');
  if (!request || request.phase !== 'requested') throw new Error('Missing request');
  const link = await test.connect();
  vi.spyOn(Date, 'now').mockReturnValue(Date.parse(request.requestedAt) + 30_000);
  link.control.receive(quiet());
  await link.control.settled();
  expect(stops).toEqual([]);
  expect((await readComputerControl(test.store, test.silo, 'assistant'))?.phase).toBe('failed');
}
it('expires an accepted receipt before calling root stop without a deadline watcher',
  expiresBeforeStop);

async function gatesBeforeApprovalWake(withIssuer: boolean) {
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
  link.approvals.receive({ type: 'approval_waiting', approvalId,
    conversationId: 'chat', turnId: 'first' });
  link.approvals.poll(await test.store.head());
  await link.approvals.settled();
  if (!withIssuer) {
    await delay(30);
    expect(test.frames.map(frameType)).toEqual(['resume']);
    expect(link.approvals.size).toBe(1);
    return;
  }
  function replied() {
    return test.frames.some(isSettlement);
  }
  function isSettlement(frame: GateFrame) {
    return frame.type === 'approval_settled';
  }
  await until(replied);
  expect(test.frames.map(frameType)).toEqual(['resume', 'bridge_gate', 'approval_settled']);
}
it.each([true, false])('requires local gate delivery before an approval wake (issuer: %s)',
  gatesBeforeApprovalWake);
