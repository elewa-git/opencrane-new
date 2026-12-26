/** @file Check that a budget stop reaches the intended turn and survives a reconnect. */

import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';
import { once } from 'node:events';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { Readable } from 'node:stream';
import { setTimeout as delay } from 'node:timers/promises';

import { Client } from 'minio/dist/esm/minio.mjs';
import { afterEach, expect, it, vi } from 'vitest';
import { WebSocket, WebSocketServer } from 'ws';
import { z } from 'zod';

import type { EventPayload } from '@opencrane/events-definitions/types';
import { tokenIssuer } from '@opencrane/auth/tokens';
import { until } from '@opencrane/authz/testing';
import { BudgetActor } from '@opencrane/models/budget-actor';
import { createLogger } from '@opencrane/observability';
import type { AgentSession } from '@opencrane/conversations/bridge-input/types';
import { chatHistory } from '@opencrane/conversations/commands';
import { sha256Hex } from '@opencrane/events-digest';
import { messageJsonSchema, messageObjectSchema } from '@opencrane/protocol-json';

import { computerListener } from '../../../../../tests/fixtures/computer/src/computer-bridge.ts';
import { computerChannel } from '../../../../computer/test/support/bridge/channel.ts';
import { connectBridge } from '../../../src/chat/bridge.ts';
import { assistantProcessor } from '../../../src/chat/turns/bridge-poll.ts';
import { observeFrames } from '../../routines/bridge-frames.ts';
import { viewFixture } from '../../support/viewing/view-fixture.ts';
import {
  AccessCase, ActorId, AssistantKind, BridgeCommand, Execution, MessageField, SessionContext,
  SessionFrame, SharedEvent, SigningFormat, WorkStatus,
} from '../../conversations/examples.ts';

const personalAssistant = 'assistant';
const teamAssistant = 'team-assistant';
const firstThread = 'thread-1';
const secondThread = 'thread-2';
const firstStop = 'first-stop';
const budgetStop = 'budget';
const stopFrame = 'stop';
const stopRequest = 'agent.turn_stop_requested';
const turnInterrupted = 'bridge_interrupted';
const fileBegin = 'file_begin';
const fileEnd = 'file_end';
const fileReceived = 'file_received';
const turnInterrupt = 'turn/interrupt';
const turnCompleted = 'turn/completed';
const chatTask = 'chat_turn';
const firstChat = 'conversation-first';
const budgetStream = 'budget-test';
const readingUpload = 'object read';
const memberStream = 'member-alice';
const firstPayer = 'payer-a';
const secondPayer = 'payer-b';

const tokenLifetimeMs = 60_000;
const beforeRetryMs = 600;
const remainingWaitMs = 450;
const retryDelayMs = beforeRetryMs + remainingWaitMs;
const dailyLimitCents = 2000;
const monthlyLimitCents = 20000;
const recoveredLimitCents = 100000;
const userKeyMode = 0o600;
const personalPayer = 'personal';
const text = z.string();
const optionalThread = text.optional();
const sentFrame = z.object({
  type: text,
  sequence: z.optional(z.int()),
  token: text.optional(),
  expiresAt: z.optional(z.number()),
});
const frameSchema = sentFrame.catchall(messageJsonSchema);
type Frame = z.infer<typeof frameSchema>;
type RpcInput = z.infer<typeof messageObjectSchema>;
type LoadedCatalogue = { loadKey: string };
type View = Awaited<ReturnType<typeof viewFixture>>;
type FileFixture = ReturnType<typeof prepareUpload>;
type Turn = { conversationId: string; turnId: string };
type AssistantKindValue = typeof AssistantKind[keyof typeof AssistantKind];

let fixture: Awaited<ReturnType<typeof budgetBridge>> | undefined;

/** Fail if a budget stop unexpectedly opens a remote desktop. */
function noDesktop(): Promise<never>
{
  return Promise.reject(new Error('No viewer is needed'));
}

/** Remove temporary stores, sockets and credentials after each case. */
async function cleanup()
{
  vi.restoreAllMocks();
  await fixture?.close();
  fixture = undefined;
}
afterEach(cleanup);

/** Give each bridge a temporary signing key for the test connection. */
async function issueTokens(directory: string)
{
  const keyOptions = { namedCurve: 'P-256',
    privateKeyEncoding: { type: SigningFormat.Private, format: 'pem' },
    publicKeyEncoding: { type: SigningFormat.Public, format: 'pem' } } as const;
  const key = generateKeyPairSync('ec', keyOptions);
  const privateKeyPath = `${directory}/key.pem`;
  await writeFile(privateKeyPath, key.privateKey, { mode: userKeyMode });
  const issuerOptions = { privateKeyPath, issuer: 'https://bridge.test/' };
  return tokenIssuer(issuerOptions);
}

/** Record the team Computer before using the real channel. */
async function prepareAssistant(view: View, realChannel: boolean)
{
  const assistantId = realChannel ? teamAssistant : personalAssistant;
  const kind = realChannel ? AssistantKind.Team : AssistantKind.Personal;
  if (realChannel) {
    const assistant = { assistantId, ownerId: AssistantKind.Team, kind, payingGroupId: firstPayer };
    await view.append(`assistant-${assistantId}`, SharedEvent.AssistantCreated, assistant);
    const claim = { assistantId, computerId: 'desktop', sandboxUid: 'sandbox',
      generation: 1, tokenId: 'token:test' };
    await view.append(`computer-${assistantId}`, SharedEvent.ComputerClaimed, claim);
    const ready = { assistantId, computerId: 'desktop', generation: 1, podUid: 'fixture' };
    await view.append(`computer-${assistantId}`, SharedEvent.ComputerReady, ready);
  }
  return { assistantId, kind };
}

/** Track the grants and interruptions sent to each simulated thread. */
function prepareDriver(directory: string)
{
  const interrupts: RpcInput[] = [];
  const grants: string[] = [];
  const revocations: string[] = [];
  const catalogues = new Set<string>();
  let threadCount = 0;

  /** Count grant and revocation requests separately for each thread. */
  function grant(thread: string, _conversation: string, token: string)
  {
    if (token)
      grants.push(thread);
    else
      revocations.push(thread);
    return Promise.resolve();
  }

  /** Record which catalogues are active during this turn. */
  function catalogue(input: LoadedCatalogue)
  {
    catalogues.add(input.loadKey);
    return Promise.resolve();
  }

  /** Remove only the catalogue for the interrupted turn. */
  function dropCatalogue(loadKey: string)
  {
    catalogues.delete(loadKey);
    return Promise.resolve();
  }

  /** Give the Computer a temporary credential to sign in. */
  function credential()
  {
    return { value: 'test', expiresAt: Date.now() + tokenLifetimeMs };
  }

  /** Return distinct thread IDs and record the exact target of each interrupt. */
  function rpc(method: string, input: RpcInput)
  {
    if (method === BridgeCommand.ThreadStart) {
      threadCount++;
      return Promise.resolve({ thread: { id: `thread-${threadCount}` } });
    }
    if (method === turnInterrupt)
      interrupts.push(input);
    const threadId = optionalThread.parse(input['threadId']);
    return Promise.resolve({ turn: { id: `codex-${threadId}` } });
  }
  const driver = { rpc, grant, catalogue, dropCatalogue, credential,
    journal: `${directory}/reports` };
  return { driver, grants, interrupts, revocations, catalogues };
}

/** Keep the file contents and saved digest identical for every read. */
function prepareUpload()
{
  const objectOptions = { endPoint: '127.0.0.1', useSSL: false };
  const objects = new Client(objectOptions);
  const bytes = Buffer.from('file contents');
  const sha256 = sha256Hex(bytes);

  /** Provide fresh bytes on every request without contacting object storage. */
  function readObject()
  {
    return Promise.resolve(Readable.from([bytes]));
  }
  const getObjectSpy = vi.spyOn(objects, 'getObject');
  getObjectSpy.mockImplementation(readObject);
  return { objects, bytes, sha256 };
}

/** Acknowledge completed file transfers from the test socket. */
function watchUploads(
  server: ReturnType<typeof computerListener>['server'], frames: Frame[], sha256: string,
)
{
  const socketOptions = { server };
  const computers = new WebSocketServer(socketOptions);

  /** Listen to frames on each connection, including a replacement socket. */
  function connected(socket: WebSocket)
  {

    /** Check every incoming frame before acknowledging an upload. */
    function receive(bytes: Buffer)
    {
      const frame = frameSchema.parse(JSON.parse(bytes.toString()));
      frames.push(frame);
      if (frame['type'] === fileEnd) {
        const receipt = { type: fileReceived, fileId: 'upload', sha256 };
        socket.send(JSON.stringify(receipt));
      }
    }
    socket.on('message', receive);
  }
  computers.on('connection', connected);
  return computers;
}

/** Inspect outgoing frames without stopping delivery to the real Computer channel. */
function watchFrames(socket: WebSocket, frames: Frame[])
{
  const send = socket.send.bind(socket);

  /** Keep all sent fields for exact comparisons of the budget stop. */
  function recordSend(data: string | Buffer | Uint8Array)
  {
    if (typeof data !== 'string')
      throw new Error('Expected a text bridge frame');
    const frame = frameSchema.parse(JSON.parse(data));
    frames.push(frame);
    send(data);
  }
  observeFrames(socket, recordSend);
}

/** Build the saved messages, admissions, uploads and stops for each session. */
function saveTurns(view: View, assistantId: string, kind: AssistantKindValue, file: FileFixture)
{
  const { bytes, sha256 } = file;
  const sessions: AgentSession[] = [];

  /** Save a message and remember the payer and session the processor must use. */
  async function message(conversationId: string, payer: string = personalPayer)
  {
    const created = { conversationId, assistantId, createdBy: ActorId.Alice,
      mode: SessionContext.Agent, payingGroupId: payer };
    await view.append(`conversation-${conversationId}`, SharedEvent.ConversationCreated, created);

    const encrypted = { utterance: 'Keep working' };
    const posted = { conversationId, authorId: ActorId.Alice, authorKind: MessageField.Human,
      contentType: MessageField.Text, executionMode: Execution.MemoryFree, ...encrypted };
    const saved = await view.append(`conversation-${conversationId}`, SharedEvent.MessagePosted, posted);
    const session: AgentSession = { conversationId, assistantId, createdBy: ActorId.Alice,
      mode: SessionContext.Agent, createdAt: saved.time, assistantKind: kind };
    sessions.push(session);
    return { conversationId, turnId: saved.id };
  }

  /** Record the start of the same turn in both conversation and Computer history. */
  async function start(turn: Turn, payer: string = personalPayer, threadId: string = firstThread)
  {
    const started = { ...turn, assistantId, threadId };
    await view.append(`conversation-${turn.conversationId}`, SharedEvent.TurnStarted, started);
    const admitted = { ...started, requesterId: ActorId.Alice, computerId: 'desktop',
      task: chatTask, payingGroupId: payer, executionMode: Execution.MemoryFree };
    await view.append(`computer-${assistantId}`, SharedEvent.ComputerStarted, admitted);
  }

  /** Save the stop reference that must reach the Computer unchanged. */
  async function stop(turn: Turn, stopId: string = firstStop)
  {
    const stopped = { ...turn, reason: budgetStop, stopId };
    await view.append(`conversation-${turn.conversationId}`, stopRequest, stopped);
  }

  /** Save a file that would otherwise be delivered before the stopped turn. */
  async function upload(turn: Turn)
  {
    const uploaded = { conversationId: turn.conversationId, fileId: 'upload',
      uploadedBy: ActorId.Alice, name: 'upload.txt', size: bytes.length, sha256, mime: 'text/plain',
      objectKey: `test/${turn.conversationId}/upload` };
    await view.append(`conversation-${turn.conversationId}`, 'file.uploaded', uploaded);
  }
  return { sessions, message, start, stop, upload };
}

/** Hold and replace the connection independently of the turn processor. */
async function openBridge(
  options: Parameters<typeof connectBridge>[0],
  input: Parameters<typeof connectBridge>[1],
  tokens: Parameters<typeof connectBridge>[2],
  frames: Frame[],
  realChannel: boolean,
)
{
  let link = { ...await connectBridge(options, input, tokens), connectionId: 1 };
  if (realChannel)
    watchFrames(link.socket, frames);
  let connectionGate: Promise<void> | undefined;
  let connectionEntered: (() => void) | undefined;

  /** Allow a test to hold the connection while the event store changes. */
  async function connection()
  {
    connectionEntered?.();
    await connectionGate;
    return link;
  }

  /** Signal when the processor needs a connection and wait for the test to release it. */
  function pauseConnection()
  {
    const entered = Promise.withResolvers<void>();
    const release = Promise.withResolvers<void>();
    connectionGate = release.promise;
    connectionEntered = entered.resolve;
    return { entered: entered.promise, release: release.resolve };
  }

  /** Let the processor distinguish a reconnected Computer from the original one. */
  function connectionId()
  {
    return link.connectionId;
  }
  /** Replace the socket and discard frames delivered on the old connection. */
  async function reconnect()
  {
    link.socket.terminate();
    await once(link.socket, 'close');
    await link.settled();
    link = { ...await connectBridge(options, input, tokens), connectionId: 2 };
    frames.length = 0;
  }

  /** Repeat the original stop to check that cleanup runs only once. */
  async function repeatStop()
  {
    const stop = frames.find(isStop);
    if (!stop) {
      throw new Error('Expected a saved Stop frame');
    }
    link.socket.send(JSON.stringify(stop));
    // Wait for the repeated frame and the fixture's resolved cleanup promises.
    await flush();
  }

  /** Register the event listener before sending the ping. Only delivery matters here. */
  async function receivePong(): Promise<void>
  {
    await once(link.socket, 'pong');
  }

  /** Check that all earlier frames have been delivered on the current socket. */
  async function flush()
  {
    const pong = receivePong();
    link.socket.ping();
    await pong;
  }

  /** Interrupt the connection before closing the Computer. */
  async function end()
  {
    link.socket.terminate();
    await link.settled();
  }
  return { connection, connectionId, pauseConnection, reconnect, repeatStop, flush, end };
}

/** Connect a budget actor and turn processor to the selected test Computer. */
async function budgetBridge(realChannel = false)
{
  const view = await viewFixture(noDesktop);
  const directory = await mkdtemp(`${tmpdir()}/budget-bridge-`);
  const tokens = await issueTokens(directory);
  const actor = new BudgetActor(view.nats.store, 'test');
  await actor.start(dailyLimitCents, monthlyLimitCents, personalPayer);
  const { assistantId, kind } = await prepareAssistant(view, realChannel);
  const { server, listen } = computerListener();
  const frames: Frame[] = [];
  const { driver, grants, interrupts, revocations, catalogues } = prepareDriver(directory);
  const running = realChannel ? computerChannel(driver, server) : undefined;
  const channel = running?.channel;
  const file = prepareUpload();
  const { objects, bytes, sha256 } = file;
  const computers = realChannel ? undefined : watchUploads(server, frames, sha256);
  const address = await listen();
  const options = { ...view, store: view.nats.store, silo: 'test' };
  const input = { url: `ws://127.0.0.1:${address.port}/bridge`,
    computerId: 'desktop', assistantId, bearer: 'test' };
  const bridge = await openBridge(options, input, tokens, frames, realChannel);
  const { connection, connectionId, pauseConnection, reconnect, repeatStop } = bridge;
  const watchOptions = { ...options, objects };
  const processor = assistantProcessor(watchOptions, tokens, new Set<string>(), connection,
    connectionId, createLogger('budget-bridge-test'));
  const { sessions, message, start, stop, upload } = saveTurns(view, assistantId, kind, file);

  /** Process only the selected sessions and wait for the Computer to receive the frames. */
  async function process(conversationId?: string)
  {

    /** Include all sessions unless a test chose a particular conversation. */
    function selected(session: AgentSession)
    {
      return conversationId === undefined || session.conversationId === conversationId;
    }
    const selectedSessions = sessions.filter(selected);
    await processor.processAssistant(selectedSessions);
    await bridge.flush();
  }

  /** Close active clients and remove the temporary key and journal. */
  async function close()
  {
    const settled = bridge.end();
    for (const socket of computers?.clients ?? [])
      socket.terminate();
    await settled;
    await channel?.close();
    computers?.close();
    server.close();
    await view.close();
    await rm(directory, { recursive: true, force: true });
  }
  return { ...options, actor, assistantId, frames, interrupts, grants, revocations, catalogues,
    channel, objects, bytes,
    message, start, stop, process, reconnect, repeatStop, pauseConnection, upload, close };
}

/** Find the stop command delivered to the Computer. */
function isStop(frame: Frame)
{
  return frame['type'] === stopFrame;
}

/** Detect accidental redelivery of a stopped turn. */
function isTurn(frame: Frame)
{
  return frame['type'] === SessionFrame.Turn;
}

/** Ignore the initial request to resume the existing session. */
function isWork(frame: Frame)
{
  return frame['type'] !== SessionFrame.Resume;
}

/** Count stop requests saved in the conversation history. */
function isSavedStop(row: Awaited<ReturnType<typeof chatHistory>>[number])
{
  return row.event.type === stopRequest;
}

/** Check that a saved stop has priority over a waiting upload. */
async function stopBeforeUpload()
{
  fixture = await budgetBridge();
  const turn = await fixture.message('first');
  await fixture.start(turn);
  await fixture.stop(turn);
  await fixture.upload(turn);
  await fixture.process();
  const work = fixture.frames.filter(isWork);
  const responseCheck = expect(work[0]);
  responseCheck.toEqual({ type: stopFrame, ...turn, reason: budgetStop, stopId: firstStop });
  const filterCheck = expect(fixture.frames.filter(isTurn));
  filterCheck.toEqual([]);
  const uploadFrames = expect(work);
  uploadFrames.toContainEqual(expect.objectContaining({ type: fileBegin }));
}

it('sends the saved budget Stop before uploads and never redelivers its started turn', stopBeforeUpload);

/** Keep stopped work out of the queue even after funding is restored. */
async function neverResendsStoppedWork(delivered: boolean)
{
  fixture = await budgetBridge();
  const turn = await fixture.message('first');
  if (delivered)
    await fixture.process();
  fixture.frames.length = 0;
  await fixture.stop(turn);
  const limit = { scope: AccessCase.Global, ceilingCents: recoveredLimitCents, setBy: ActorId.Alice };
  await fixture.actor.configure(limit);
  await fixture.process();
  await fixture.process();
  const filterCheck = expect(fixture.frames.filter(isTurn));
  filterCheck.toEqual([]);
  if (delivered)
    assert.equal(fixture.frames.filter(isStop).length, 1);
  await fixture.reconnect();
  await fixture.process();
  const filterCheckAgain = expect(fixture.frames.filter(isTurn));
  filterCheckAgain.toEqual([]);
}

it.each([false, true])('never sends stopped queued work after recovery (delivered: %s)',
  neverResendsStoppedWork);

/** Retry a missing acknowledgement until the turn reaches a final state. */
async function retriesUntilTerminal(terminal: string)
{
  fixture = await budgetBridge();
  const turn = await fixture.message('first');
  await fixture.start(turn);
  await fixture.stop(turn);
  await fixture.process();
  assert.equal(fixture.frames.filter(isStop).length, 1);
  await fixture.process();
  await delay(beforeRetryMs);
  await fixture.process();
  assert.equal(fixture.frames.filter(isStop).length, 1);
  await delay(remainingWaitMs);
  await fixture.process();
  assert.equal(fixture.frames.filter(isStop).length, 2);
  await fixture.reconnect();
  await fixture.process();
  const filterCheck = expect(fixture.frames.filter(isWork)[0]);
  filterCheck.toEqual({
    type: stopFrame, ...turn, reason: budgetStop, stopId: firstStop,
  });
  const filterCheckAgain = expect(fixture.frames.filter(isTurn));
  filterCheckAgain.toEqual([]);
  const subject = terminal === SharedEvent.ComputerClosed
    ? `computer-${fixture.assistantId}` : firstChat;
  let data: EventPayload = turn;
  if (terminal === SharedEvent.ComputerClosed) {
    data = { ...turn, assistantId: fixture.assistantId, computerId: 'desktop',
      requesterId: ActorId.Alice, task: chatTask, status: WorkStatus.Completed };
  } else if (terminal === SharedEvent.TurnFailed) {
    data = { ...turn, reason: turnInterrupted };
  }
  await fixture.append(subject, terminal, data);
  fixture.frames.length = 0;
  await delay(retryDelayMs);
  await fixture.process();
  assert.deepEqual(fixture.frames.filter(isWork), []);
  const rows = await chatHistory(fixture.store, 'test', 'first');
  assert.equal(rows.filter(isSavedStop).length, 1);
}

it.each([SharedEvent.TurnCompleted, SharedEvent.TurnFailed, SharedEvent.ComputerClosed])(
  'retries a lost Stop at least a second apart and on reconnect until %s', retriesUntilTerminal);

/** Send the first stop without reading the budget a second time. */
async function firstSavedReference()
{
  fixture = await budgetBridge();
  const turn = await fixture.message('first');
  await fixture.start(turn);
  await fixture.stop(turn);
  await fixture.stop(turn, 'later-stop');
  const reads = vi.spyOn(fixture.store, 'readStream');
  await fixture.process();

  /** Detect any extra reads of the budget history. */
  function budgetRead(call: typeof reads.mock.calls[number])
  {
    return call[0] === budgetStream;
  }

  /** Count the reads needed to find the saved stop. */
  function chatRead(call: typeof reads.mock.calls[number])
  {
    return call[0] === firstChat;
  }
  const filterCheck = expect(reads.mock.calls.filter(budgetRead));
  filterCheck.toEqual([]);
  assert.equal(reads.mock.calls.filter(chatRead).length, 1);
  const filterCheckAgain = expect(fixture.frames.filter(isStop));
  filterCheckAgain.toEqual([
    { type: stopFrame, ...turn, reason: budgetStop, stopId: firstStop },
  ]);
}

it('uses only the first saved budget reference and the exact safe frame fields', firstSavedReference);

/** Interrupt one payer while the other continues on the same Computer. */
async function isolatesRealTurns()
{
  fixture = await budgetBridge(true);
  const test = fixture;
  const first = await test.message('first', firstPayer);
  const second = await test.message('second', secondPayer);
  await test.start(first, firstPayer, firstThread);
  await test.start(second, secondPayer, secondThread);
  // Replay saved admissions with their original payers on the shared computer.
  await test.process('first');

  /** Wait until the first thread has its own grant. */
  function firstGranted()
  {
    return test.grants.length === 1;
  }
  await until(firstGranted);
  await test.process('second');

  /** Wait until both payers have independent grants. */
  function bothGranted()
  {
    return test.grants.length === 2;
  }
  await until(bothGranted);
  await test.stop(first);
  test.frames.length = 0;
  await test.process();

  /** Confirm that the first stop reached the running turn. */
  function interrupted()
  {
    return test.interrupts.length > 0;
  }
  await until(interrupted);
  const revocationsCheck = expect(test.revocations);
  revocationsCheck.toEqual([firstThread]);
  assert.equal(test.catalogues.size, 1);
  const interruptsCheck = expect(test.interrupts);
  interruptsCheck.toEqual([{ threadId: firstThread, turnId: 'codex-thread-1' }]);
  const filterCheck = expect(test.frames.filter(isStop));
  filterCheck.toEqual([
    { type: stopFrame, ...first, reason: budgetStop, stopId: firstStop },
  ]);
  const filterCheckAgain = expect(test.frames.filter(isTurn));
  filterCheckAgain.toEqual([]);
  await test.repeatStop();
  const interruptsCheckAgain = expect(test.interrupts);
  interruptsCheckAgain.toEqual([
    { threadId: firstThread, turnId: 'codex-thread-1' },
  ]);
  const revocationsCheckAgain = expect(test.revocations);
  revocationsCheckAgain.toEqual([firstThread]);
  assert.equal(test.catalogues.size, 1);
  const grantsCheck = expect(test.grants);
  grantsCheck.toEqual([firstThread, secondThread]);
  assert.ok(test.channel);
  await test.channel.renew(secondThread);
  const grantsCheckAgain = expect(test.grants);
  grantsCheckAgain.toEqual([firstThread, secondThread, secondThread]);

  /** Identify the grant renewal for the unaffected turn. */
  function secondAcknowledgement(frame: Frame)
  {
    return frame['type'] === SessionFrame.Ack && frame['sequence'] === 2;
  }
  const acknowledgement = test.frames.find(secondAcknowledgement);
  assert.equal(typeof acknowledgement?.['token'], 'string');
  assert.ok(acknowledgement?.expiresAt);
  assert.ok(acknowledgement.expiresAt > Date.now());
  assert.equal(acknowledgement?.['refused'], undefined);
  const completion = { method: turnCompleted,
    params: { threadId: secondThread, turn: { status: WorkStatus.Completed } } };
  test.channel.notification(completion);

  /** Check that the unaffected payer’s turn can still finish. */
  async function secondCompleted()
  {
    const rows = await chatHistory(test.store, 'test', 'second');

    /** Find a successful completion in the saved history. */
    function completed(row: typeof rows[number])
    {
      return row.event.type === SharedEvent.TurnCompleted;
    }
    return rows.some(completed);
  }
  await until(secondCompleted);
  const rows = await chatHistory(test.store, 'test', 'second');
  assert.deepEqual(rows.filter(isSavedStop), []);
  const stoppedRows = await chatHistory(test.store, 'test', 'first');
  const savedStops = stoppedRows.filter(isSavedStop);
  assert.equal(savedStops.length, 1);
  assert.deepEqual(test.interrupts, [{ threadId: firstThread, turnId: 'codex-thread-1' }]);
}

it('interrupts only the stopped payer on the real team computer channel', isolatesRealTurns);

/** Hold a new socket open until the old turn has been stopped. */
async function stopDuringReconnect()
{
  fixture = await budgetBridge();
  const turn = await fixture.message('first');
  await fixture.start(turn);
  await fixture.process();
  assert.equal(fixture.frames.filter(isTurn).length, 1);
  // Force another conversation pass while the replacement connection is still opening.
  await fixture.upload(turn);
  const gate = fixture.pauseConnection();
  const processing = fixture.process();
  try {
    await gate.entered;
    await fixture.stop(turn);
    await fixture.reconnect();
  } finally {
    gate.release();
    await processing;
  }
  const work = fixture.frames.filter(isWork);
  const stopped = expect.soft(work[0]);
  stopped.toEqual({ type: stopFrame, ...turn, reason: budgetStop, stopId: firstStop });
  const filterCheck = expect(fixture.frames.filter(isTurn));
  filterCheck.toEqual([]);
}

it('sends a Stop saved while reconnect opens before releasing work on the new socket',
  stopDuringReconnect);

/** Save a stop while the processor prepares a file or checks access. */
async function stopDuringPreparation(wait: string)
{
  fixture = await budgetBridge();
  const turn = await fixture.message('first');
  const entered = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  if (wait === readingUpload) {
    await fixture.upload(turn);
    const bytes = fixture.bytes;

    /** Hold the file read until the stop is saved. */
    async function pausedObjectRead()
    {
      entered.resolve();
      await release.promise;
      return Readable.from([bytes]);
    }
    const getObjectSpy = vi.spyOn(fixture.objects, 'getObject');
    getObjectSpy.mockImplementation(pausedObjectRead);
  } else {
    const read = fixture.store.readStream.bind(fixture.store);

    /** Keep the member check pending until the stop is saved. */
    async function* pausedMembershipRead(subject: string, from?: number, deadline?: number)
    {
      if (subject === memberStream) {
        entered.resolve();
        await release.promise;
      }
      yield* read(subject, from, deadline);
    }
    const readStreamSpy = vi.spyOn(fixture.store, 'readStream');
    readStreamSpy.mockImplementation(pausedMembershipRead);
  }
  const processing = fixture.process();
  try {
    await entered.promise;
    await fixture.stop(turn);
  } finally {
    release.resolve();
    await processing;
  }
  const filterCheck = expect(fixture.frames.filter(isWork)[0]);
  filterCheck.toEqual({
    type: stopFrame, ...turn, reason: budgetStop, stopId: firstStop,
  });
  const filterCheckAgain = expect(fixture.frames.filter(isTurn));
  filterCheckAgain.toEqual([]);
}

it.each([readingUpload, 'membership read'])(
  'sends a Stop saved during %s before releasing the prepared work', stopDuringPreparation);

/** Save a stop while the last position check is returning. */
async function stopDuringFinalPositionReply()
{
  fixture = await budgetBridge();
  const test = fixture;
  const turn = await test.message('first');
  await test.start(turn);
  await test.process();
  assert.equal(test.frames.filter(isTurn).length, 1);
  await test.reconnect();
  const entered = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  const head = test.store.head.bind(test.store);
  let conversationReads = 0;

  /** Delay only the last read of this conversation’s position. */
  async function delayFinalPosition(subject?: string, deadline?: number)
  {
    const position = await head(subject, deadline);
    if (subject === firstChat) {
      conversationReads++;
      if (conversationReads === 4) {
        entered.resolve();
        await release.promise;
      }
    }
    return position;
  }
  const headSpy = vi.spyOn(test.store, 'head');
  headSpy.mockImplementation(delayFinalPosition);
  const processing = test.process();
  try {
    await entered.promise;
    await test.stop(turn);
  } finally {
    release.resolve();
    await processing;
  }
  const stopped = expect.soft(test.frames.filter(isWork)[0]);
  stopped.toEqual({
    type: stopFrame, ...turn, reason: budgetStop, stopId: firstStop,
  });
  const noTurns = expect.soft(test.frames.filter(isTurn));
  noTurns.toEqual([]);
  await test.process();
  const filterCheck = expect(test.frames.filter(isStop));
  filterCheck.toEqual([
    { type: stopFrame, ...turn, reason: budgetStop, stopId: firstStop },
  ]);
}

it('sends a Stop saved during the final position reply without redelivering the turn',
  stopDuringFinalPositionReply);
