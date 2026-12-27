/** @file Verify control handovers and recovery on a Computer bridge. */

import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { Readable } from 'node:stream';

import { Client } from 'minio/dist/esm/minio.mjs';
import { WebSocket, WebSocketServer } from 'ws';
import { afterEach, beforeAll, expect, it, vi } from 'vitest';
import { z } from 'zod';

import type { EventPayload } from '@opencrane/events-definitions/types';
import { history } from '@opencrane/event-store/event-history';
import type { StoredEvent } from '@opencrane/event-store/contract';
import { createEventStore } from '@opencrane/event-store/jetstream';
import { savePausing } from '@opencrane/computers-control-pausing/writer';
import { turnCommand } from '@opencrane/computers-lifecycle/turns';
import { readComputerControl } from '@opencrane/auth/computer-summary';
import { fileUploadedDataSchema } from '@opencrane/events-files';
import { createLogger } from '@opencrane/observability';
import { envelope } from '@opencrane/event-store/model-event';
import { chatHistory } from '@opencrane/conversations/commands';
import type { AgentSession } from '@opencrane/conversations/bridge-input/types';
import { conversations, listOpenConversations } from '@opencrane/projections/conversations';
import { suspendComputer } from '@opencrane/computers-lifecycle';
import { computerFrameSchema } from '@opencrane/conversations-frames';
import { messageObjectSchema } from '@opencrane/protocol-json';
import { sha256Hex } from '@opencrane/events-digest';

import {
  takeoverClock, waitForControl, trackPauseObservations,
} from '../../../support/desktop/takeover-clock.ts';
import { assistantProcessor } from '../../../../src/chat/turns/bridge-poll.ts';
import { recordReport } from '../../../../src/chat/reports/reports.ts';
import { connectBridge } from '../../../../src/chat/bridge.ts';
import { assistantSnapshot, processConversation } from '../../../../src/chat/turns/bridge-conversation.ts';
import { viewFixture } from '../../../support/viewing/view-fixture.ts';
import { readSocketMessage } from '../../../support/sockets/socket-inbox.ts';
import { temporaryIssuer } from '../../../support/bridge/connection/issuer.ts';
import {
  AssistantKind, SharedEvent, SessionFrame, WorkStatus, Execution, MessageField,
  SessionContext,
} from '../../../conversations/examples.ts';
import {
  chatSubject, computerSubject, controlRequested, executorStop, ControlPhase,
  TakeoverRecord,
} from '../examples.ts';

const deliveryTestTimeoutMs = 30_000;
const pauseDeadlineMs = 30_000;
const clockRollbackMs = -60_000;
const reportTimeoutMs = 10_000;
const FileFrame = {
  Begin: 'file_begin',
  End: 'file_end',
  Received: 'file_received',
} as const;
const deliveredEvent = 'file.delivered';
const uploadedEvent = 'file.uploaded';
const desktopId = 'desktop';
const chatId = 'chat';
const closedConversation = 'conversation_closed';
const bridgeInterrupted = 'bridge_interrupted';
const stopInterrupted = 'stop_interrupted';
const privateExit = 'agent.private_exited';
const participationSubject = 'participation-chat';
const stopRequest = 'stop';
const pauseTimeout = 'pause_timeout';
const closedEvent = 'conversation.closed';

const controlFrame = messageObjectSchema.and(computerFrameSchema);
const failureData = z.object({ reason: z.string() });
const turnData = z.object({ turnId: z.string() });
const eventSubject = z.object({ type: z.string(), subject: z.string() });
const eventIdentity = z.object({ type: z.string(), id: z.string() });
const eventType = z.object({ type: z.string() });
const streamInfo = z.object({ config: messageObjectSchema });

type ControlFrame = z.infer<typeof controlFrame>;
type AssistantType = typeof AssistantKind.Personal | typeof AssistantKind.Team;
type ActivePhase = typeof ControlPhase.Requested | typeof ControlPhase.Pausing;
type FinalPhase = typeof ControlPhase.Paused | typeof WorkStatus.Failed;

let tokens: Awaited<ReturnType<typeof temporaryIssuer>>;

/** Configure a real local issuer for any turn that needs a fresh Computer token. */
async function prepareIssuer()
{
  tokens = await temporaryIssuer();
}

beforeAll(prepareIssuer);

type Fixture = Awaited<ReturnType<typeof bridgeFixture>>;
let fixture: Fixture | undefined;

/** Reject any attempt to open the remote desktop while testing control. */
function noDesktop(): Promise<never>
{
  return Promise.reject(new Error('No viewer is needed'));
}

/** Release the sockets and restore all intercepted calls after each test. */
async function cleanup()
{
  vi.restoreAllMocks();
  await fixture?.close();
  fixture = undefined;
}
afterEach(cleanup);

/** Connect the Server processor to a local Computer and track the messages it receives. */
async function bridgeFixture(cachedControl = false, kind: AssistantType = AssistantKind.Personal)
{
  const view = await viewFixture(noDesktop, undefined, undefined, kind);

  const encrypted = { utterance: 'Keep working' };
  const message = await view.append(chatSubject, SharedEvent.MessagePosted, {
    conversationId: chatId, authorId: 'alice', authorKind: MessageField.Human,
    contentType: MessageField.Text, ...encrypted,
  });
  const server = createServer();
  const computers = new WebSocketServer({ server });
  const frames: ControlFrame[] = [];
  let uploading: z.infer<typeof fileUploadedDataSchema> | undefined;

  /** Collect each request on the test Computer and acknowledge complete uploads. */
  function connected(socket: WebSocket)
  {

    /** Check the frame before recording it and returning a receipt for a finished file. */
    function receive(bytes: Buffer)
    {
      const frame = readSocketMessage(bytes, controlFrame);
      frames.push(frame);
      if (frame.type === FileFrame.Begin) {
        const { type: _type, ...file } = frame;
        uploading = fileUploadedDataSchema.parse(file);
      }
      if (frame.type === FileFrame.End && uploading) {
        const receipt = {
          type: FileFrame.Received, fileId: uploading.fileId, sha256: uploading.sha256,
        };
        socket.send(JSON.stringify(receipt));
      }
    }
    socket.on('message', receive);
  }
  computers.on('connection', connected);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  if (!address || typeof address === 'string')
    throw new Error('Missing bridge port');
  const options = { ...view, store: view.nats.store, silo: 'test' };
  const bridge = {
    url: `ws://127.0.0.1:${address.port}`, computerId: desktopId,
    assistantId: 'assistant', bearer: 'test-token',
  };
  const link = { ...await connectBridge(options, bridge), connectionId: 1 };
  const conversation: AgentSession = {
    conversationId: chatId, assistantId: 'assistant', createdBy: 'alice',
    mode: SessionContext.Agent, createdAt: message.time, assistantKind: kind,
  };
  const objects = new Client({ endPoint: '127.0.0.1', useSSL: false });
  let online = true;

  /** Supply the active connection or model a temporarily offline Computer. */
  function connection()
  {
    if (!online)
      return Promise.reject(new Error('Computer offline'));
    return Promise.resolve(link);
  }

  /** Change reachability without replacing the Computer or its assigned generation. */
  function setOnline(available: boolean)
  {
    online = available;
  }

  /** Return the generation of the one live test connection. */
  function connectionId()
  {
    return link.connectionId;
  }
  const watchOptions = { ...options, objects };
  const logger = createLogger('bridge-control-test');
  const connections = { refused: new Set<string>(), connection, connectionId };
  const processor = assistantProcessor(watchOptions, tokens, connections, logger);

  /** Process the same conversation from cached control or a fresh history read. */
  async function process()
  {
    if (cachedControl)
      return processor.processAssistant([conversation]);
    const lifecycle = await history(options.store, computerSubject, 'test');
    const assistant = assistantSnapshot(lifecycle, kind, 'test');
    const settings = { ...options, objects };
    const delivery = { refused: new Set<string>(), connection };
    return processConversation(settings, tokens, conversation, assistant, delivery);
  }

  /** Create a fresh processor to recover work using only the saved records. */
  async function restart()
  {
    const restarted = { refused: new Set<string>(), connection, connectionId };
    const recovered = assistantProcessor(watchOptions, tokens, restarted, logger);
    return recovered.processAssistant([conversation]);
  }

  /** Run one stop check and wait for pending deliveries to finish. */
  async function pollStops()
  {
    processor.pollStops([conversation]);
    await processor.settledStops();
  }

  /** Request control of the Computer while its first turn may still be active. */
  async function intendControl()
  {
    return view.append(computerSubject, TakeoverRecord.Requested, {
      assistantId: 'assistant', computerId: desktopId, generation: 1, podUid: 'fixture',
      conversationId: chatId, requesterId: 'alice', requesterEventId: message.id,
      takeoverId: 'control', leaseId: 'control', reason: controlRequested,
      affectedTurnIds: [message.id],
    });
  }
  const bytes = Buffer.from('file contents');

  /** Save the digest and size of the file whose delivery the test observes. */
  async function upload(fileId: string)
  {
    const sha256 = sha256Hex(bytes);
    return view.append(chatSubject, uploadedEvent, {
      conversationId: chatId, fileId, uploadedBy: 'alice', name: `${fileId}.txt`,
      size: bytes.length, sha256, mime: 'text/plain', objectKey: `test/chat/${fileId}`,
    });
  }

  /** Listen for the Computer to answer before sending the ping. */
  async function waitForPong(): Promise<void>
  {
    await once(link.socket, 'pong');
  }

  /** Wait for all preceding messages before checking the received frames. */
  async function flushFrames()
  {
    const pong = waitForPong();
    link.socket.ping();
    await pong;
  }

  /** Send a report from the Computer that opened the bridge. */
  function report(value: ControlFrame)
  {
    const peer = [...computers.clients][0];
    if (!peer)
      throw new Error('Computer socket missing');
    peer.send(JSON.stringify(value));
  }

  /** Record an exit with the identity of the original or a replacement Computer. */
  async function appendExit(turnId: string, computerId = desktopId)
  {
    const event = envelope('test', chatSubject, privateExit, {
      conversationId: chatId, turnId,
    });
    event.source = 'computer-bridge';
    event.principal = { kind: MessageField.Agent, id: 'assistant' };
    event.report = { computerId, sequence: 1, digest: '0'.repeat(64) };
    await view.nats.seed([event]);
  }
  const watchers: (() => Promise<void>)[] = [];

  /** Run the control watcher until the test requests shutdown. */
  function startControls(connect = connection, store = options.store)
  {
    const watchedOptions = { ...watchOptions, store };
    const refused = new Set<string>();
    const watched = { refused, connection: connect, connectionId };
    const watcher = assistantProcessor(watchedOptions, tokens, watched, logger);
    watcher.forgetMissing([conversation]);
    const abort = new AbortController();
    const watching = watcher.watchControls(abort.signal);

    /** Cancel the watcher and wait for all outstanding work to stop. */
    async function stop()
    {
      abort.abort();
      await watching;
    }
    watchers.push(stop);
    const controls = { forgetMissing: watcher.forgetMissing };
    return Object.assign(stop, controls);
  }

  /** Stop each watcher before releasing the Server and Computer connections. */
  async function close()
  {
    for (const stop of watchers)
      await stop();
    link.socket.terminate();
    for (const socket of computers.clients)
      socket.terminate();
    await link.settled();
    computers.close();
    server.close();
    await view.close();
  }
  return { ...options, objects, bytes, message, link, frames, report, appendExit, setOnline,
    process, restart,
    pollStops, logger,
    append: view.append, runner: view.runner, db: view.db,
    intendControl, upload, flushFrames, startControls, close };
}

/** Keep the original messages when closing a conversation with queued inputs. */
async function settleQueuedInputs()
{
  fixture = await bridgeFixture();
  const test = fixture;
  const second = await test.append(chatSubject, SharedEvent.MessagePosted, {
    conversationId: chatId, authorId: 'alice', authorKind: MessageField.Human,
      contentType: MessageField.Text,
    ...({ utterance: 'Another request' }),
  });
  await test.append(chatSubject, SharedEvent.MessagePosted, {
    conversationId: chatId, authorId: 'routine', authorKind: MessageField.System,
      contentType: MessageField.Text,
    ...({ utterance: 'Routine update' }),
  });
  await test.append(chatSubject, closedEvent, {
    conversationId: chatId, closedBy: 'alice',
  });

  await test.restart();
  await test.restart();
  await test.flushFrames();

  const rows = await chatHistory(test.store, 'test', chatId);
  const failures = rows.filter(isClosedFailure);
  assert.deepEqual(failures.map(turnIdOf), [test.message.id, second.id]);
  assert.equal(rows.filter(isPosted).length, 3);
  assert.deepEqual(test.frames.filter(isTurnOrFile), []);
}

it('fails each queued input once after close and keeps the original messages',
  settleQueuedInputs);

/** Include a closed conversation while it may still need cleanup. */
async function watchesClosedAgentSession()
{
  fixture = await bridgeFixture();
  const test = fixture;
  await test.append(chatSubject, closedEvent, {
    conversationId: chatId, closedBy: 'alice',
  });
  await test.runner.run(conversations);

  const candidates = await listOpenConversations(test.db, 'test');
  const ids = candidates.map(candidateId);
  assert.ok(ids.includes(chatId));
}

/** Restore the missing Computer close after a terminal agent event. */
async function repairComputerClose()
{
  fixture = await bridgeFixture();
  const test = fixture;
  const turn = await startFixtureTurn(test);
  await test.append(chatSubject, SharedEvent.TurnFailed, {
    conversationId: chatId, turnId: turn.turnId, reason: bridgeInterrupted,
  });
  await test.append(chatSubject, closedEvent, {
    conversationId: chatId, closedBy: 'alice',
  });

  await test.restart();
  await test.restart();

  const rows = await history(test.store, computerSubject, 'test');
  assert.equal(rows.filter(isComputerTurnClosed).length, 1);
  assert.deepEqual(test.frames.filter(isTurnOrFile), []);
}

it('keeps a closed agent session in the watcher list after projection catches up',
  watchesClosedAgentSession);

/** Record the start on both sides so the test can interrupt either side independently. */
async function startFixtureTurn(test: Fixture, executionMode?: typeof Execution.Restricted)
{
  const turn = {
    conversationId: chatId, assistantId: 'assistant', turnId: test.message.id,
    threadId: 'thread', ...(executionMode ? { executionMode } : {}),
  };
  await test.append(chatSubject, SharedEvent.TurnStarted, turn);
  await test.append(computerSubject, SharedEvent.ComputerStarted, {
    ...turn, requesterId: 'alice', computerId: desktopId, task: 'chat_turn',
    payingGroupId: AssistantKind.Personal,
  });
  return turn;
}

it('recovers a missing computer close once after an agent terminal and restart',
  repairComputerClose);

/** Restore the agent outcome from the saved Computer close. */
async function repairTurnEnding()
{
  fixture = await bridgeFixture();
  const test = fixture;
  const turn = await startFixtureTurn(test);
  await test.append(computerSubject, SharedEvent.ComputerClosed, {
    ...turn, requesterId: 'alice', computerId: desktopId, task: 'chat_turn',
    payingGroupId: AssistantKind.Personal, status: WorkStatus.Completed,
  });
  await test.append(chatSubject, closedEvent, {
    conversationId: chatId, closedBy: 'alice',
  });

  await test.process();
  await test.process();

  const rows = await chatHistory(test.store, 'test', chatId);
  const matched = rows.filter(isAgentCompleted);
  assert.deepEqual(matched.map(turnIdOf), [turn.turnId]);
  assert.deepEqual(test.frames.filter(isStop), []);
}

it('recovers a missing agent terminal from a saved computer close once',
  repairTurnEnding);

/** Wait for an exit from the original Computer before completing a private turn. */
async function keepPrivateTurnPending()
{
  fixture = await bridgeFixture(true);
  const test = fixture;
  const turn = await startFixtureTurn(test, Execution.Restricted);
  await test.append(chatSubject, SharedEvent.TurnFailed, {
    conversationId: chatId, turnId: turn.turnId, reason: stopInterrupted,
  });
  await test.append(computerSubject, SharedEvent.ComputerClosed, {
    ...turn, requesterId: 'alice', computerId: desktopId, task: 'chat_turn',
    payingGroupId: AssistantKind.Personal, executionMode: Execution.Restricted, status: WorkStatus.Failed,
  });
  await test.append(chatSubject, closedEvent, {
    conversationId: chatId, closedBy: 'alice',
  });

  assert.equal(await test.process(), true);
  const before = await chatHistory(test.store, 'test', chatId);
  assert.deepEqual(before.filter(isAgentCompleted), []);
  await test.appendExit(turn.turnId, 'replacement');
  assert.equal(await test.process(), true);
  await test.appendExit(turn.turnId);

  assert.equal(await test.process(), false);
  await test.process();
  const after = await chatHistory(test.store, 'test', chatId);
  assert.deepEqual(after.filter(isClosedFailure), []);
  assert.deepEqual(after.filter(isAgentCompleted), []);
  assert.deepEqual(test.frames.filter(isTurnOrFile), []);
}

it('keeps a restricted turn pending until its private process exit is saved',
  keepPrivateTurnPending);

/** Keep the Computer awake until the private process exits. */
async function keepSuspendProtection()
{
  fixture = await bridgeFixture(true);
  const test = fixture;
  const turn = await startFixtureTurn(test, Execution.Restricted);
  await test.append(chatSubject, SharedEvent.TurnFailed, {
    conversationId: chatId, turnId: turn.turnId, reason: stopInterrupted,
  });
  await test.append(chatSubject, closedEvent, {
    conversationId: chatId, closedBy: 'alice',
  });

  assert.equal(await test.process(), true);
  const before = await history(test.store, computerSubject, 'test');
  assert.deepEqual(before.filter(isComputerTurnClosed), []);
  const ready = before.find(isComputerReady)?.event;
  if (!ready)
    throw new Error('Ready computer fixture missing');
  const state = { assistantId: 'assistant', computerId: desktopId, latest: ready, ready };
  assert.equal((await suspendComputer(test.store, state)).type, SharedEvent.ComputerReady);

  await test.appendExit(turn.turnId);
  await test.process();
  const after = await history(test.store, computerSubject, 'test');
  assert.equal(after.filter(isComputerTurnClosed).length, 1);
}

it('does not release computer suspend protection before private exit',
  keepSuspendProtection);

/** Delay the Computer close until the exit arrives after its failure report. */
async function awaitPrivateExit()
{
  fixture = await bridgeFixture(true, AssistantKind.Team);
  const test = fixture;
  const turn = await startFixtureTurn(test, Execution.Restricted);
  await test.append(chatSubject, closedEvent, {
    conversationId: chatId, closedBy: 'alice',
  });
  const common = { conversationId: chatId, turnId: turn.turnId,
    assistantId: 'assistant', executionMode: Execution.Restricted };
  test.report({ ...common, sequence: 1, previousSequence: 0,
    type: SharedEvent.TurnFailed, reason: stopInterrupted });

  /** Wait for the failure before sending the private process exit. */
  async function savedFailure()
  {
    const rows = await chatHistory(test.store, 'test', chatId);
    assert.equal(rows.filter(isClosedFailure).length, 0);

    /** Find the failure that the Computer sent before its exit record. */
    function isReportedFailure(row: (typeof rows)[number])
    {
      return row.event.type === SharedEvent.TurnFailed;
    }
    assert.equal(rows.filter(isReportedFailure).length, 1);
  }
  await vi.waitFor(savedFailure, { timeout: reportTimeoutMs });
  const before = await history(test.store, computerSubject, 'test');
  assert.deepEqual(before.filter(isComputerTurnClosed), []);

  test.report({ ...common, sequence: 2, previousSequence: 1,
    type: privateExit });

  /** Wait for the private process to finish before replaying the conversation. */
  async function savedExit()
  {
    const rows = await chatHistory(test.store, 'test', chatId);

    /** Identify the recorded end of private execution. */
    function isExit(row: (typeof rows)[number])
    {
      return row.event.type === privateExit;
    }
    assert.equal(rows.filter(isExit).length, 1);
  }
  await vi.waitFor(savedExit, { timeout: reportTimeoutMs });
  await test.restart();
  const after = await history(test.store, computerSubject, 'test');
  assert.equal(after.filter(isComputerTurnClosed).length, 1);
}

it('defers a reported computer ending until the private exit report arrives',
  awaitPrivateExit);

/** Refuse a private exit with extra text before storing a report digest. */
async function rejectPrivateBytes()
{
  fixture = await bridgeFixture();
  const test = fixture;
  const report = { sequence: 1, previousSequence: 0, type: privateExit,
    conversationId: chatId, turnId: test.message.id, assistantId: 'assistant',
    executionMode: Execution.Restricted, text: 'private reply' };
  const context = { ...test, silo: 'test', computerId: desktopId, assistantId: 'assistant' };
  const refusal = expect(recordReport(test.store, context, report));
  await refusal.rejects.toThrow(
    'Private exit report mismatch');
  const rows = await chatHistory(test.store, 'test', chatId);

  /** Identify the recorded end of private execution. */
  function isExit(row: (typeof rows)[number])
  {
    return row.event.type === privateExit;
  }
  assert.deepEqual(rows.filter(isExit), []);
}

it('refuses private bytes in an exit report before saving a digest',
  rejectPrivateBytes);

/** Repeat only the stop request when no acknowledgement arrives. */
async function repeatStop()
{
  fixture = await bridgeFixture();
  const test = fixture;
  const turn = await startFixtureTurn(test);
  await test.append(computerSubject, SharedEvent.ComputerStarted, {
    conversationId: 'other', assistantId: 'assistant', turnId: 'other-input',
    threadId: 'bob-thread', requesterId: 'bob', computerId: desktopId,
    task: 'chat_turn', payingGroupId: AssistantKind.Personal,
  });
  await test.append(chatSubject, closedEvent, {
    conversationId: chatId, closedBy: 'alice',
  });

  await test.process();
  test.link.sentStops.set(`close:${turn.turnId}`, -Infinity);
  await test.process();
  await test.flushFrames();

  const stops = test.frames.filter(isStop);
  const stopsCheck = expect(stops);
  stopsCheck.toEqual([
    expect.objectContaining({ turnId: turn.turnId, reason: closedConversation }),
    expect.objectContaining({ turnId: turn.turnId, reason: closedConversation }),
  ]);
  assert.equal(stops.every(isChatStop), true);
  assert.deepEqual(test.frames.filter(isTurnOrFile), []);
}

it('retries a closed turn Stop without sending its input again',
  repeatStop);

/** Observe a close that was saved only in the participation history. */
async function stopAfterLegacyClose()
{
  fixture = await bridgeFixture(true);
  const test = fixture;
  const turn = await startFixtureTurn(test);

  await test.process();
  await test.append(participationSubject, closedEvent, {
    conversationId: chatId, closedBy: 'alice',
  });

  await test.process();
  await test.flushFrames();
  const filterCheck = expect(test.frames.filter(isStop));
  filterCheck.toEqual([
    expect.objectContaining({ turnId: turn.turnId, conversationId: chatId }),
  ]);
}

it('stops a running turn after a legacy close changes only participation history',
  stopAfterLegacyClose);

/** Avoid reading the same conversation on every stop check. */
async function skipUnchangedChat()
{
  fixture = await bridgeFixture(true);
  const test = fixture;
  await test.append(chatSubject, SharedEvent.TurnFailed, {
    conversationId: chatId, turnId: test.message.id, reason: bridgeInterrupted,
  });
  await test.append(participationSubject, closedEvent, {
    conversationId: chatId, closedBy: 'alice',
  });
  await test.process();

  const reads = vi.spyOn(test.store, 'readStream');
  await test.pollStops();

  /** Count history reads of the conversation being closed. */
  function isChatRead(call: typeof reads.mock.calls[number])
  {
    return call[0] === chatSubject || call[0] === participationSubject;
  }
  assert.deepEqual(reads.mock.calls.filter(isChatRead), []);
}

it('does not reread an unchanged legacy closed chat during Stop polling',
  skipUnchangedChat);

/** Keep the Computer ready while its own close is missing. */
async function keepComputerReady()
{
  fixture = await bridgeFixture();
  const test = fixture;
  const turn = await startFixtureTurn(test);
  await test.append(chatSubject, closedEvent, {
    conversationId: chatId, closedBy: 'alice',
  });
  await test.append(chatSubject, SharedEvent.TurnFailed, {
    conversationId: chatId, turnId: turn.turnId, reason: bridgeInterrupted,
  });
  const computerRows = await history(test.store, computerSubject, 'test');
  const ready = computerRows.find(isComputerReady)?.event;
  if (!ready)
    throw new Error('Ready computer fixture missing');
  const state = { assistantId: 'assistant', computerId: desktopId, latest: ready, ready };

  assert.equal((await suspendComputer(test.store, state)).type, SharedEvent.ComputerReady);
  await test.process();
  assert.equal((await suspendComputer(test.store, state)).type, 'computer.suspended');
}

it('keeps the computer ready until the closed chat turn has a computer ending',
  keepComputerReady);

/** Protect an admitted turn even if its queued input was cancelled. */
async function preserveLateStart()
{
  fixture = await bridgeFixture(true);
  const test = fixture;
  await test.append(chatSubject, closedEvent, {
    conversationId: chatId, closedBy: 'alice',
  });
  await test.process();
  const turn = {
    conversationId: chatId, assistantId: 'assistant', turnId: test.message.id,
    threadId: 'thread', requesterId: 'alice', computerId: desktopId,
    task: 'chat_turn', payingGroupId: AssistantKind.Personal,
  };
  await test.append(computerSubject, SharedEvent.ComputerStarted, turn);

  assert.equal(await test.process(), true);
  await test.flushFrames();
  assert.equal(test.frames.filter(isStop).length, 1);
  assert.deepEqual(test.frames.filter(isTurnOrFile), []);
  const rows = await chatHistory(test.store, 'test', chatId);
  assert.equal(rows.filter(isClosedFailure).length, 1);
}

it('keeps a late admitted start pending after a queued cancellation',
  preserveLateStart);

/** Settle a lost Computer generation without waking a replacement. */
async function settleLostComputer()
{
  fixture = await bridgeFixture();
  const test = fixture;
  const turn = await startFixtureTurn(test);
  await test.append(computerSubject, 'computer.lost', {
    assistantId: 'assistant', computerId: desktopId,
  });
  await test.append(chatSubject, closedEvent, {
    conversationId: chatId, closedBy: 'alice',
  });

  await test.process();
  await test.process();
  const rows = await chatHistory(test.store, 'test', chatId);
  const matched = rows.filter(isClosedFailure);
  assert.deepEqual(matched.map(turnIdOf), [turn.turnId]);
  const computerRows = await history(test.store, computerSubject, 'test');
  assert.equal(computerRows.filter(isComputerTurnClosed).length, 1);
  assert.deepEqual(test.frames.filter(isStop), []);
}

it('settles a lost generation without opening another computer connection',
  settleLostComputer);

/** Wait for the private turn before closing its original Computer generation. */
async function retainOfflineTurn()
{
  fixture = await bridgeFixture(true);
  const test = fixture;
  const turn = await startFixtureTurn(test, Execution.Restricted);
  test.setOnline(false);
  await test.append(chatSubject, closedEvent, {
    conversationId: chatId, closedBy: 'alice',
  });

  assert.equal(await test.process(), true);
  assert.deepEqual(test.frames.filter(isStop), []);
  test.setOnline(true);
  assert.equal(await test.process(), true);
  await test.flushFrames();
  const filterCheckAgain = expect(test.frames.filter(isStop));
  filterCheckAgain.toEqual([
    expect.objectContaining({ turnId: turn.turnId, conversationId: chatId }),
  ]);
  await test.append(computerSubject, SharedEvent.ComputerClaimed, {
    assistantId: 'assistant', computerId: desktopId, generation: 2,
    tokenId: 'token:replacement',
  });
  await test.append(computerSubject, SharedEvent.ComputerReady, {
    assistantId: 'assistant', computerId: desktopId, generation: 2, podUid: 'new-pod',
  });
  await test.process();
  await test.process();

  const computerRows = await history(test.store, computerSubject, 'test');
  const endings = computerRows.filter(isComputerTurnClosed);
  assert.equal(endings.length, 1);
  const dataCheck = expect(endings[0]?.event.data);
  dataCheck.toMatchObject({
    turnId: turn.turnId, computerId: desktopId,
  });
  assert.equal(test.frames.filter(isStop).length, 1);
}

it('keeps offline private work pending and closes only its original generation',
  retainOfflineTurn);

/** Finish the private turn when the old Computer can no longer report an exit. */
async function settleReplacedComputer()
{
  fixture = await bridgeFixture(true);
  const test = fixture;
  const turn = await startFixtureTurn(test, Execution.Restricted);
  await test.append(chatSubject, SharedEvent.TurnFailed, {
    conversationId: chatId, turnId: turn.turnId, reason: stopInterrupted,
  });
  await test.append(computerSubject, SharedEvent.ComputerClosed, {
    ...turn, requesterId: 'alice', computerId: desktopId, task: 'chat_turn',
    payingGroupId: AssistantKind.Personal, executionMode: Execution.Restricted, status: WorkStatus.Failed,
  });
  await test.append(chatSubject, closedEvent, {
    conversationId: chatId, closedBy: 'alice',
  });
  await test.append(computerSubject, SharedEvent.ComputerClaimed, {
    assistantId: 'assistant', computerId: 'replacement', generation: 2,
    tokenId: 'token:replacement',
  });
  await test.append(computerSubject, SharedEvent.ComputerReady, {
    assistantId: 'assistant', computerId: 'replacement', generation: 2, podUid: 'new-pod',
  });

  assert.equal(await test.process(), false);
  await test.flushFrames();
  assert.deepEqual(test.frames.filter(isStop), []);
}

it('settles an ended private turn when its computer is replaced before an exit report',
  settleReplacedComputer);

/** Bound the number of cancellations and history reads in each pass. */
async function limitCloseWork()
{
  fixture = await bridgeFixture(true);
  const test = fixture;
  const turn = await startFixtureTurn(test);
  await test.append(chatSubject, SharedEvent.TurnFailed, {
    conversationId: chatId, turnId: turn.turnId, reason: bridgeInterrupted,
  });
  for (let index = 0; index < 96; index++) {
    await test.append(chatSubject, SharedEvent.MessagePosted, {
      conversationId: chatId, authorId: 'alice', authorKind: MessageField.Human,
        contentType: MessageField.Text,
      ...({ utterance: `Queued request ${index}` }),
    });
  }
  await test.append(chatSubject, closedEvent, {
    conversationId: chatId, closedBy: 'alice',
  });
  const reads = vi.spyOn(test.store, 'readStream');
  assert.equal(await test.process(), true);
  const firstRows = await chatHistory(test.store, 'test', chatId);
  const firstCount = firstRows.filter(isClosedFailure).length;
  assert.ok(firstCount > 0);
  assert.ok(firstCount < 97);

  /** Count reads of the conversation independently of Computer activity. */
  function isConversationRead(call: typeof reads.mock.calls[number])
  {
    return call[0] === chatSubject;
  }
  assert.ok(reads.mock.calls.filter(isConversationRead).length < 5);
  let pending = true;
  for (let pass = 0; pass < 8 && pending; pass++) {
    const progress = await test.process();
    if (typeof progress === 'boolean') {
      pending = progress;
    } else {
      pending = progress.pending;
    }
  }
  assert.equal(pending, false);
  const finalRows = await chatHistory(test.store, 'test', chatId);
  assert.equal(finalRows.filter(isClosedFailure).length, 96);
  const computerRows = await history(test.store, computerSubject, 'test');
  const matched = computerRows.filter(isComputerTurnClosed);
  assert.deepEqual(matched.map(turnIdOf), [turn.turnId]);
}

it('bounds queued close cancellations and reads each history once per pass',
  limitCloseWork);

/** Repair an existing turn before clearing all the other queued inputs. */
async function repairCloseBeforeQueue()
{
  fixture = await bridgeFixture(true);
  const test = fixture;
  const turn = await startFixtureTurn(test);
  await test.append(chatSubject, SharedEvent.TurnFailed, {
    conversationId: chatId, turnId: turn.turnId, reason: bridgeInterrupted,
  });
  for (let index = 0; index < 32; index++) {
    const input = await test.append(chatSubject, SharedEvent.MessagePosted, {
      conversationId: chatId, authorId: 'alice', authorKind: MessageField.Human,
        contentType: MessageField.Text,
      ...({ utterance: `Waiting request ${index}` }),
    });
    await test.append(chatSubject, SharedEvent.TurnStarted, {
      conversationId: chatId, assistantId: 'assistant', turnId: input.id,
      threadId: `waiting-${index}`,
    });
  }
  await test.append(chatSubject, closedEvent, {
    conversationId: chatId, closedBy: 'alice',
  });

  assert.equal(await test.process(), true);
  const computerRows = await history(test.store, computerSubject, 'test');
  const matched = computerRows.filter(isComputerTurnClosed);
  assert.deepEqual(matched.map(turnIdOf), [turn.turnId]);
  const rows = await chatHistory(test.store, 'test', chatId);
  assert.deepEqual(rows.filter(isClosedFailure), []);
}

it('repairs a computer ending while 32 other closed inputs still wait',
  repairCloseBeforeQueue);

/** Keep the earlier waiting input visible after the latest batch settles. */
async function retainEarlierInput()
{
  fixture = await bridgeFixture(true);
  const test = fixture;
  await test.append(chatSubject, SharedEvent.TurnStarted, {
    conversationId: chatId, assistantId: 'assistant', turnId: test.message.id,
    threadId: 'waiting-first',
  });
  await test.append(computerSubject, SharedEvent.ComputerStarted, {
    conversationId: chatId, assistantId: 'assistant', turnId: test.message.id,
    threadId: 'waiting-first', requesterId: 'alice', computerId: desktopId,
    task: 'chat_turn', payingGroupId: AssistantKind.Personal,
  });
  for (let index = 0; index < 31; index++) {
    await test.append(chatSubject, SharedEvent.MessagePosted, {
      conversationId: chatId, authorId: 'alice', authorKind: MessageField.Human,
        contentType: MessageField.Text,
      ...({ utterance: `Settled request ${index}` }),
    });
  }
  await test.append(chatSubject, closedEvent, {
    conversationId: chatId, closedBy: 'alice',
  });

  assert.equal(await test.process(), true);
  assert.equal(await test.process(), true);
  const rows = await chatHistory(test.store, 'test', chatId);
  assert.equal(rows.filter(isClosedFailure).length, 31);
  await test.append(chatSubject, SharedEvent.TurnFailed, {
    conversationId: chatId, turnId: test.message.id, reason: bridgeInterrupted,
  });
  await test.append(computerSubject, SharedEvent.ComputerClosed, {
    conversationId: chatId, assistantId: 'assistant', turnId: test.message.id,
    threadId: 'waiting-first', requesterId: 'alice', computerId: desktopId,
    task: 'chat_turn', payingGroupId: AssistantKind.Personal, status: WorkStatus.Failed,
  });
  assert.equal(await test.process(), true);
  assert.equal(await test.process(), false);
}

it('keeps an earlier waiting input pending after the last input batch settles',
  retainEarlierInput);

/** Recheck work admitted by the Computer during cancellation. */
async function recheckLateStart()
{
  fixture = await bridgeFixture();
  const test = fixture;
  const second = await test.append(chatSubject, SharedEvent.MessagePosted, {
    conversationId: chatId, authorId: 'alice', authorKind: MessageField.Human,
      contentType: MessageField.Text,
    ...({ utterance: 'Second request' }),
  });
  await test.append(chatSubject, closedEvent, {
    conversationId: chatId, closedBy: 'alice',
  });
  const append = test.store.append.bind(test.store);
  let started = false;

  /** Admit a second turn as the cleanup worker attempts to cancel it. */
  async function appendWithStart(input: Parameters<typeof append>[0])
  {
    const result = await append(input);
    const event = eventSubject.parse(input.event);
    if (!started && event.type === SharedEvent.TurnFailed
      && event.subject === chatSubject) {
      started = true;
      await test.append(computerSubject, SharedEvent.ComputerStarted, {
        conversationId: chatId, assistantId: 'assistant', turnId: second.id,
        threadId: 'second-thread', requesterId: 'alice', computerId: desktopId,
        task: 'chat_turn', payingGroupId: AssistantKind.Personal,
      });
    }
    return result;
  }
  const appendSpy = vi.spyOn(test.store, 'append');
  appendSpy.mockImplementation(appendWithStart);

  const refusal = expect(test.process());
  await refusal.rejects.toThrow('Close cleanup changed; retrying');
  const rows = await chatHistory(test.store, 'test', chatId);
  const matched = rows.filter(isClosedFailure);
  const failedIds = matched.map(turnIdOf);
  assert.ok(!failedIds.includes(second.id));
  const processCheck = expect(await test.process());
  processCheck.toMatchObject({ pending: true });
  await test.flushFrames();
  const stops = test.frames.filter(isStop);
  const sent = expect(stops);
  sent.toContainEqual(expect.objectContaining({ turnId: second.id }));
}

it('rechecks a queued input when a computer start arrives during the cleanup pass',
  recheckLateStart);

/** Identify the Computer’s own acknowledgement that the turn has ended. */
function isComputerTurnClosed(row: StoredEvent)
{
  return row.event.type === SharedEvent.ComputerClosed;
}

/** Find the successful agent outcome in conversation history. */
function isAgentCompleted(row: StoredEvent)
{
  return row.event.type === SharedEvent.TurnCompleted;
}

/** Count only stop commands sent to the Computer. */
function isStop(frame: ControlFrame)
{
  return frame.type === stopRequest;
}

/** Check that the stop request names the conversation being tested. */
function isChatStop(frame: ControlFrame)
{
  return frame['conversationId'] === chatId;
}

/** Locate the last reported ready state before a suspension check. */
function isComputerReady(row: StoredEvent)
{
  return row.event.type === SharedEvent.ComputerReady;
}

/** Distinguish an automatic cancellation from a Computer failure. */
function isClosedFailure(row: StoredEvent)
{
  return row.event.type === SharedEvent.TurnFailed &&
    failureData.parse(row.event.data).reason === closedConversation;
}

/** Read the affected turn from the stored event. */
function turnIdOf(row: StoredEvent)
{
  return turnData.parse(row.event.data).turnId;
}

/** Count original posts separately from the outcomes that follow them. */
function isPosted(row: StoredEvent)
{
  return row.event.type === SharedEvent.MessagePosted;
}

/** Compare watcher candidates by conversation. */
function candidateId(row: Awaited<ReturnType<typeof listOpenConversations>>[number])
{
  return row.conversationId;
}

/** Deliver a saved stop even when control intent blocks new turns. */
async function deliversStopAfterIntent(cachedControl: boolean)
{
  fixture = await bridgeFixture(cachedControl);
  const turn = {
    conversationId: chatId, assistantId: 'assistant', turnId: fixture.message.id,
    threadId: 'thread',
  };
  await fixture.append(chatSubject, SharedEvent.TurnStarted, turn);
  await fixture.append(computerSubject, SharedEvent.ComputerStarted, {
    ...turn, requesterId: 'alice', computerId: desktopId,
    task: 'chat_turn', payingGroupId: AssistantKind.Personal,
  });
  await fixture.intendControl();
  await fixture.append(chatSubject, 'agent.turn_stop_requested', {
    conversationId: chatId, turnId: fixture.message.id, requestedBy: 'alice',
  });

  await fixture.process();
  await fixture.flushFrames();

  const expected = expect(fixture.frames);
  expected.toContainEqual({
    type: stopRequest, turnId: fixture.message.id, conversationId: chatId,
  });
  assert.deepEqual(fixture.frames.filter(isTurnOrFile), []);
}

it.each([false, true])('delivers a saved stop after control intent with cached control: %s',
  deliversStopAfterIntent, deliveryTestTimeoutMs);

/** Identify work that must stay blocked during the handover. */
function isTurnOrFile(frame: ControlFrame)
{
  return frame.type === SessionFrame.Turn || frame.type.startsWith('file_');
}

/** Request control while the object store is still reading the file. */
async function holdsUploadsDuringObjectRead(cachedControl: boolean)
{
  fixture = await bridgeFixture(cachedControl);
  const test = fixture;
  await test.upload('first');
  await test.upload('second');
  const reading = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();

  /** Return the exact bytes of the upload without using an external object store. */
  async function readObject()
  {
    reading.resolve();
    await release.promise;
    return Readable.from([test.bytes]);
  }
  const objectReads = vi.spyOn(test.objects, 'getObject');
  objectReads.mockImplementation(readObject);
  const processing = test.process();
  try {
    await reading.promise;
    await test.intendControl();
  } finally {
    release.resolve();
    await processing;
  }
  await test.flushFrames();

  assert.deepEqual(test.frames.filter(isTurnOrFile), []);
  assert.equal(objectReads.mock.calls.length, 1);
  const rows = await chatHistory(test.store, 'test', chatId);
  assert.equal(rows.some(isDelivered), false);
}

it.each([false, true])('holds files when intent arrives during object reads with cached control: %s',
  holdsUploadsDuringObjectRead, deliveryTestTimeoutMs);

/** Identify evidence of a completed upload. */
function isDelivered(row: StoredEvent)
{
  return row.event.type === deliveredEvent;
}

/** Request control between the delivery history check and the send. */
async function holdsUploadAfterDeliveryHistoryRead(cachedControl: boolean)
{
  fixture = await bridgeFixture(cachedControl);
  const test = fixture;
  await test.upload('first');

  /** Return the exact bytes of the upload without using an external object store. */
  function readObject()
  {
    return Promise.resolve(Readable.from([test.bytes]));
  }
  const getObjectSpy = vi.spyOn(test.objects, 'getObject');
  getObjectSpy.mockImplementation(readObject);
  const readStream = test.store.readStream.bind(test.store);
  let changed = false;

  /** Change control immediately after the selected history read. */
  async function* readBeforeIntent(...args: Parameters<typeof readStream>)
  {
    yield* readStream(...args);
    // Save intent after the sender's history read, before it can transmit a file.
    if (args[0] === chatSubject && !changed) {
      changed = true;
      await test.intendControl();
    }
  }

  /** Intercept only reads performed during this delivery attempt. */
  async function deliverAfterIntent(...args: Parameters<typeof test.link.deliver>)
  {
    const reading = vi.spyOn(test.store, 'readStream');
    reading.mockImplementation(readBeforeIntent);
    try {
      await deliver(...args);
    } finally {
      reading.mockRestore();
    }
  }
  const deliver = test.link.deliver;
  test.link.deliver = deliverAfterIntent;

  await test.process();
  await test.flushFrames();

  assert.equal(changed, true);
  assert.deepEqual(test.frames.filter(isTurnOrFile), []);
  const rows = await chatHistory(test.store, 'test', chatId);
  assert.equal(rows.some(isDelivered), false);
}

it.each([false, true])('holds files after delivery history reads with cached control: %s',
  holdsUploadAfterDeliveryHistoryRead, deliveryTestTimeoutMs);

/** Keep the remaining files back when control changes during the first upload. */
async function holdsRestOfUploadBatch(cachedControl: boolean)
{
  fixture = await bridgeFixture(cachedControl);
  const test = fixture;
  await test.upload('first');
  await test.upload('second');

  /** Return the exact bytes of the upload without using an external object store. */
  function readObject()
  {
    return Promise.resolve(Readable.from([test.bytes]));
  }
  const objectReads = vi.spyOn(test.objects, 'getObject');
  objectReads.mockImplementation(readObject);
  const deliver = test.link.deliver;
  let changed = false;

  /** Save the control request as soon as the first file reaches the Computer. */
  async function deliverBeforeIntent(...args: Parameters<typeof deliver>)
  {
    await deliver(...args);
    if (!changed) {
      changed = true;
      await test.intendControl();
    }
  }
  test.link.deliver = deliverBeforeIntent;

  await test.process();
  await test.flushFrames();

  assert.equal(changed, true);
  assert.equal(objectReads.mock.calls.length, 1);
  const delivered = test.frames.filter(isFileBegin);
  assert.equal(delivered.length, 1);
  assert.equal(delivered[0]?.['fileId'], 'first');
  const rows = await chatHistory(test.store, 'test', chatId);
  const receipts = rows.filter(isDelivered);
  assert.equal(receipts.length, 1);
  const dataCheck = expect(receipts[0]?.event.data);
  dataCheck.toMatchObject({ fileId: 'first' });
}

it.each([false, true])('holds the remaining upload batch with cached control: %s',
  holdsRestOfUploadBatch, deliveryTestTimeoutMs);

/** Count transfers that actually started. */
function isFileBegin(frame: ControlFrame)
{
  return frame.type === FileFrame.Begin;
}

/** Request control during the selected read after Server checks its cached state. */
async function holdsTurnAfterSnapshot(subject: string)
{
  fixture = await bridgeFixture(true);
  const test = fixture;
  const readStream = test.store.readStream.bind(test.store);
  let changed = false;

  /** Change control immediately after the selected history read. */
  async function* readBeforeIntent(...args: Parameters<typeof readStream>)
  {
    yield* readStream(...args);
    // Save intent during preparation, after the watcher has cached the ready computer.
    if (args[0] === subject && !changed) {
      changed = true;
      await test.intendControl();
    }
  }
  const readStreamSpy = vi.spyOn(test.store, 'readStream');
  readStreamSpy.mockImplementation(readBeforeIntent);

  await test.process();
  await test.flushFrames();

  assert.equal(changed, true);
  assert.deepEqual(test.frames.filter(isTurnOrFile), []);
}

it.each([chatSubject, 'member-alice'])(
  'holds a new turn when intent arrives after the cached snapshot during %s reads',
  holdsTurnAfterSnapshot, deliveryTestTimeoutMs);

/** Refuse new work even after a settled pause or failed control request. */
async function holdsSavedOutcome(phase: FinalPhase)
{
  fixture = await bridgeFixture(true);
  const binding = { assistantId: 'assistant', computerId: desktopId, generation: 1,
    podUid: 'fixture', takeoverId: 'control', affectedTurnIds: [] };
  let data: EventPayload = { ...binding, reason: pauseTimeout };
  if (phase === ControlPhase.Paused) {
    data = { ...binding, bridgeEpoch: 'bridge', supervisorEpoch: 'supervisor',
      quietProof: 'complete' };
  }
  // Check the outcome itself: a preceding request must not hide a missing type check.
  await fixture.append(computerSubject, `takeover.${phase}`, data);
  await fixture.process();
  await fixture.flushFrames();
  assert.deepEqual(fixture.frames.filter(isTurnOrFile), []);
}

it.each([ControlPhase.Paused, WorkStatus.Failed] as const)('holds a new chat turn after saved %s',
  holdsSavedOutcome);

/** Send a stop without waiting for another conversation message. */
async function stopOutsideDelivery()
{
  fixture = await bridgeFixture(true);
  const test = fixture;
  const turn = await startFixtureTurn(test);
  await test.append(chatSubject, 'agent.turn_stop_requested', {
    conversationId: chatId, turnId: turn.turnId, requestedBy: 'alice',
  });
  await test.pollStops();
  await test.flushFrames();
  const filterCheck = expect(test.frames.filter(isStop));
  filterCheck.toEqual([
    expect.objectContaining({ turnId: turn.turnId, conversationId: chatId }),
  ]);
}

it('sends a manual Stop without waiting for ordinary conversation delivery',
  stopOutsideDelivery);

/** Expire an old pause request without waiting for a Computer to start. */
async function expiresWithoutReadyComputer()
{
  fixture = await bridgeFixture();
  const test = fixture;
  const request = await test.intendControl();
  await test.append(computerSubject, 'computer.lost', {
    assistantId: 'assistant', computerId: desktopId,
  });
  const expired = Date.parse(request.time) + pauseDeadlineMs;
  const nowSpy = vi.spyOn(Date, 'now');
  nowSpy.mockReturnValue(expired);
  test.startControls();
  await waitForControl(test.store, WorkStatus.Failed);
}

it('fails an old request immediately on restart without a ready computer',
  expiresWithoutReadyComputer);

/** Enforce the deadline even while the Computer connection is unavailable. */
async function deadlineWithoutConnection(phase: ActivePhase, held: boolean)
{
  fixture = await bridgeFixture();
  const test = fixture;
  const request = await test.intendControl();
  const clock = takeoverClock(request.time);
  if (phase === ControlPhase.Pausing) {
    const control = await readComputerControl(test.store, 'test', 'assistant');
    if (!control || control.phase !== ControlPhase.Requested)
      throw new Error('Missing request');
    const receipt = { kind: executorStop, generation: 1, podUid: 'fixture',
      takeoverId: 'control', affectedTurnIds: [test.message.id], epoch: 'supervisor',
      executionQuiet: true, executionInventory: [], desktopInventory: [],
      quietProof: 'complete', controlEnabled: false };
    const evidence = { bridgeEpoch: 'bridge', report: receipt };
    await savePausing(test.store, 'test', control, control.position, evidence);
  }
  // Establish the first observation before moving either clock.
  await test.link.control.send();
  const connecting = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();

  /** Simulate an unavailable connection that may still be waiting to fail. */
  async function unavailable(): Promise<never>
  {
    connecting.resolve();
    if (held)
      await release.promise;
    throw new Error('Bridge unavailable');
  }
  test.startControls(unavailable);
  try {
    await connecting.promise;
    clock.advance(pauseDeadlineMs - 1, clockRollbackMs);
    await delay(300);
    assert.equal((await readComputerControl(test.store, 'test', 'assistant'))?.phase, phase);
    clock.advance(pauseDeadlineMs, clockRollbackMs);
    await waitForControl(test.store, WorkStatus.Failed);
    await test.process();
    assert.deepEqual(test.frames.filter(isTurnOrFile), []);
  } finally {
    release.resolve();
  }
}

it.each([[ControlPhase.Requested, false], [ControlPhase.Requested, true], [ControlPhase.Pausing,
  false], [ControlPhase.Pausing, true]] as const)(
  'expires %s at thirty seconds with backwards time and held connection: %s',
  deadlineWithoutConnection);

/** Keep the same failure event identity across a restart and a lost reply. */
async function retriesOriginalFailure(lostReply: boolean)
{
  fixture = await bridgeFixture();
  const test = fixture;
  const request = await test.intendControl();
  const clock = takeoverClock(request.time);
  const info = await test.nats.connection.request('$JS.API.STREAM.INFO.EVENTS');
  const details = streamInfo.parse(info.json());
  const config = details.config;
  const duplicateWindowNs = 100_000_000;
  const updated = { ...config, duplicate_window: duplicateWindowNs };
  const response = await test.nats.connection.request('$JS.API.STREAM.UPDATE.EVENTS',
    new TextEncoder().encode(JSON.stringify(updated)));
  const update = messageObjectSchema.parse(response.json());
  assert.equal(update['error'], undefined);
  const append = test.store.append.bind(test.store);
  const attempted = Promise.withResolvers<void>();
  const ids = new Set<string>();
  let unavailable = true;

  /** Fail the append before or after the event reaches the store. */
  async function interrupted(command: Parameters<typeof append>[0])
  {
    const event = eventIdentity.parse(command.event);
    if (event.type === TakeoverRecord.Failed) {
      ids.add(event.id);
      attempted.resolve();
      if (unavailable) {
        if (lostReply)
          await append(command);
        throw new Error('Event store unavailable');
      }
    }
    return append(command);
  }
  const appendSpy = vi.spyOn(test.store, 'append');
  appendSpy.mockImplementation(interrupted);
  clock.advance(pauseDeadlineMs);
  const stop = test.startControls();
  await attempted.promise;
  const context = { silo: 'test', assistantId: 'assistant', computerId: desktopId };
  const start = { conversationId: chatId, turnId: test.message.id,
    threadId: 'thread', status: WorkStatus.Started };
  const refusal = expect(turnCommand(test.store, context, start));
  await refusal.rejects.toThrow('Computer control');
  await stop();
  unavailable = false;
  await delay(150);
  clock.advance(180_000);
  const restarted = await createEventStore(test.nats.connection);
  test.startControls(undefined, restarted);
  await waitForControl(test.store, WorkStatus.Failed);
  await delay(300);
  const failures: StoredEvent['event'][] = [];
  for await (const row of test.store.readStream(computerSubject)) {
    if (row.event.type === TakeoverRecord.Failed)
      failures.push(row.event);
  }
  assert.equal(failures.length, 1);
  assert.equal(ids.size, 1);
  assert.equal(failures[0]?.id, [...ids][0]);
}

it.each([false, true])('restarts the original failure after append outage; lost reply: %s',
  retriesOriginalFailure);

/** Keep the saved deadline even if a second Server sees an earlier wall clock. */
async function secondServerKeepsDeadline()
{
  fixture = await bridgeFixture();
  const test = fixture;
  const request = await test.intendControl();
  const clock = takeoverClock(request.time);
  await test.link.control.send();
  const connected = Promise.withResolvers<void>();

  /** Simulate an unavailable connection that may still be waiting to fail. */
  function unavailable(): Promise<never>
  {
    connected.resolve();
    const error = new Error('Bridge unavailable');
    return Promise.reject(error);
  }
  const first = test.startControls(unavailable);
  await connected.promise;
  clock.advance(10_000);
  const secondStore = await createEventStore(test.nats.connection);
  const secondOptions = { ...test, store: secondStore };
  const input = { url: test.link.socket.url, computerId: desktopId,
    assistantId: 'assistant', bearer: 'test-token' };
  const secondLink = await connectBridge(secondOptions, input);
  try {
    test.startControls(unavailable, secondStore);
    await first();
    clock.advance(pauseDeadlineMs, clockRollbackMs);
    await waitForControl(secondStore, WorkStatus.Failed);
    const position = await secondStore.head(computerSubject);
    await test.link.control.send();
    await delay(300);
    assert.equal(await secondStore.head(computerSubject), position);
  } finally {
    secondLink.socket.terminate();
    await secondLink.settled();
  }
}

it('keeps the saved deadline on another server after repeated polls and clock rollback',
  secondServerKeepsDeadline);

/** Stop observing deadlines during shutdown and resume after a restart. */
async function stopsDeadlineOnShutdown()
{
  fixture = await bridgeFixture();
  const test = fixture;
  const request = await test.intendControl();
  const clock = takeoverClock(request.time);
  await test.link.control.send();
  const stop = test.startControls();
  await stop();
  clock.advance(60_000);
  await delay(300);
  assert.equal((await readComputerControl(test.store, 'test', 'assistant'))?.phase, ControlPhase.Requested);
  const restarted = await createEventStore(test.nats.connection);
  test.startControls(undefined, restarted);
  await waitForControl(restarted, WorkStatus.Failed);
}

it('stops deadline work on shutdown and fails the old request on restart',
  stopsDeadlineOnShutdown);

/** Release polling after a forgotten Computer’s outstanding control work settles. */
async function retiresForgottenDeadline(pending: boolean)
{
  fixture = await bridgeFixture();
  const test = fixture;
  let clock: ReturnType<typeof takeoverClock> | undefined;
  if (pending) {
    const request = await test.intendControl();
    clock = takeoverClock(request.time);
    await test.link.control.send();
  }
  const stop = test.startControls();
  await delay(300);
  stop.forgetMissing([]);
  if (clock) {
    clock.advance(pauseDeadlineMs, clockRollbackMs);
    await waitForControl(test.store, WorkStatus.Failed);
  }
  await delay(300);
  const reads = vi.spyOn(test.store, 'head');
  await delay(600);
  await stop();
  assert.equal(reads.mock.calls.length, 0);
}

it.each([false, true])(
  'retires forgotten deadline polling after any pending request finishes: %s',
  retiresForgottenDeadline);

/** Report only a safe warning during a prolonged failure to save the outcome. */
async function logsFailureOutageOnce()
{
  fixture = await bridgeFixture();
  const test = fixture;
  const request = await test.intendControl();
  const nowSpy = vi.spyOn(Date, 'now');
  nowSpy.mockReturnValue(Date.parse(request.time) + pauseDeadlineMs);
  const warning = vi.spyOn(test.logger, 'warn');
  const append = test.store.append.bind(test.store);
  const repeated = Promise.withResolvers<void>();
  let attempts = 0;
  let unavailable = true;

  /** Delay recovery until the watcher has tried to record the failure more than once. */
  async function fail(command: Parameters<typeof append>[0])
  {
    const event = eventType.parse(command.event);
    if (event.type === TakeoverRecord.Failed && unavailable) {
      attempts++;
      if (attempts === 3)
        repeated.resolve();
      throw new Error('Private upstream credential and request details');
    }
    return append(command);
  }
  const appendSpy = vi.spyOn(test.store, 'append');
  appendSpy.mockImplementation(fail);
  test.startControls();
  await repeated.promise;
  assert.deepEqual(warning.mock.calls, [
    ['Takeover deadline check unavailable; work remains blocked'],
  ]);
  unavailable = false;
  await waitForControl(test.store, WorkStatus.Failed);
}

it('logs a fixed warning once while saving a timeout keeps failing', logsFailureOutageOnce);

/** Share the pending write across repeated polling passes. */
async function sharesActiveDeadline()
{
  fixture = await bridgeFixture();
  const test = fixture;
  const request = await test.intendControl();
  const nowSpy = vi.spyOn(Date, 'now');
  nowSpy.mockReturnValue(Date.parse(request.time) + pauseDeadlineMs);
  const append = test.store.append.bind(test.store);
  const entered = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  let attempts = 0;

  /** Prevent the first write from finishing until another poll has run. */
  async function hold(command: Parameters<typeof append>[0])
  {
    const event = eventType.parse(command.event);
    if (event.type === TakeoverRecord.Failed) {
      attempts++;
      entered.resolve();
      await release.promise;
    }
    return append(command);
  }
  const appendSpy = vi.spyOn(test.store, 'append');
  appendSpy.mockImplementation(hold);
  test.startControls();
  try {
    await entered.promise;
    await delay(600);
    assert.equal(attempts, 1);
  } finally {
    release.resolve();
  }
  await waitForControl(test.store, WorkStatus.Failed);
}

it('keeps one deadline watcher while its failure append waits across polls', sharesActiveDeadline);

/** Release observations even when no deadline task had to start. */
async function releasesAlreadyFinishedObservation()
{
  fixture = await bridgeFixture();
  const test = fixture;
  await test.intendControl();
  const observation = trackPauseObservations();
  await test.link.control.send();
  const retained = observation();
  assert.equal(retained?.size, 1);
  const failed = { assistantId: 'assistant', computerId: desktopId, generation: 1,
    podUid: 'fixture', takeoverId: 'control', affectedTurnIds: [test.message.id],
    reason: pauseTimeout };
  await test.append(computerSubject, TakeoverRecord.Failed, failed);
  const stop = test.startControls();
  await delay(300);
  await stop();
  assert.equal((await readComputerControl(test.store, 'test', 'assistant'))?.phase, WorkStatus.Failed);
  assert.equal(retained?.size, 0);
}

it('releases a finished observation even when no deadline task was started',
  releasesAlreadyFinishedObservation);
