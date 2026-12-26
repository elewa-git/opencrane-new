/** @file Replay Computer reports in sequence and keep other conversations available. */

import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
import { once } from 'node:events';
import { WebSocket } from 'ws';
import { expect, it, vi } from 'vitest';

import type { StoredEvent } from '@opencrane/event-store/contract';
import { createLogger } from '@opencrane/observability';
import { conversations } from '@opencrane/projections/conversations';
import { pgDb } from '@opencrane/projections/postgres';
import { ProjectionRunner } from '@opencrane/projections/runner';
import { databases, until } from '@opencrane/authz/testing';
import { chatHistory } from '@opencrane/conversations/commands';
import { turnCommand } from '@opencrane/computers-lifecycle/turns';
import { history, suspendComputer } from '@opencrane/computers-lifecycle';

import { type AssistantReply } from '../../../support/shared-assistant-messages.ts';
import { socketClose } from '../../../support/sockets/socket-close.ts';
import { legacyChannel } from '../../../support/bridge/legacy-journal.ts';
import { expiryChannel, publishReadyComputer } from '../../../support/bridge/expiry.ts';
import { expectReplacement, finishHeldTurn } from '../../../support/bridge/credential-checks.ts';
import {
  BridgeExample,
} from '../../../../../../tests/fixtures/computer/src/examples/bridge-examples.ts';
import { SandboxClient } from '../../../../src/computers/sandbox.ts';
import { connectBridge, watchBridges } from '../../../../src/chat/bridge.ts';
import { recordReport, reportPosition } from '../../../../src/chat/reports/reports.ts';
import {
  ActorId, SessionFrame, SharedEvent, WorkStatus, MessageField,
} from '../../examples.ts';
import {
  alreadyUsed, missingReport, aliceChat, bobTurn, aliceTurn, computerStream,
  computerIdExample, assistantIdExample, resumedComputer,
} from '../../../support/bridge/recovery/examples.ts';
import { bridgeTokens, replayFixture } from '../../../support/bridge/recovery/computer.ts';

/** Keep one thread recovering while the other acknowledges a duplicate start. */
async function acknowledgeDuplicates(closed: boolean)
{
  const fixture = await replayFixture();
  const alice = { sequence: 1, previousSequence: 0, conversationId: ActorId.Alice, turnId: aliceTurn,
    assistantId: assistantIdExample, type: SharedEvent.MessageDelta, messageId: 'reply',
    text: 'Hello Alice' };
  const start = { sequence: 2, previousSequence: 0, conversationId: ActorId.Bob, turnId: bobTurn,
    assistantId: assistantIdExample, type: SharedEvent.TurnStarted, threadId: 'thread-bob' };
  const completed = { ...start, sequence: 3, previousSequence: 2, type: SharedEvent.TurnCompleted };
  let link: Awaited<ReturnType<typeof fixture.connect>> | undefined;
  try {
    await recordReport(fixture.store, fixture.context, start);
    await recordReport(fixture.store, fixture.context, completed);
    if (closed)
      await turnCommand(fixture.store, fixture.context, { ...completed, status: WorkStatus.Completed });
    link = await fixture.connect();

    /** Wait until the resumed channel has replied. */
    function isReceiving()
    {
      return fixture.messages.length > 0;
    }
    await until(isReceiving, 1_000);
    const expectedResume = { type: SessionFrame.Resume, since: 0, approvalWaiting: true };
    const messagesCheck = expect(fixture.messages);
    messagesCheck.toEqual([expectedResume]);
    for (const report of [alice, start, completed])
      link.peer.send(JSON.stringify(report));

    /** Observe the acknowledgements or an unexpected socket closure. */
    function hasReplayed()
    {
      return fixture.messages.length === 4 || link?.socket.readyState === WebSocket.CLOSED;
    }
    await until(hasReplayed, 2_000);
    assert.equal(link.socket.readyState, link.socket.OPEN);
    const messagesCheckAgain = expect(fixture.messages);

    /** Describe each Computer report acknowledged by Server. */
    function acknowledgement(sequence: number)
    {
      return { type: SessionFrame.Ack, sequence };
    }
    const sequences = [1, 2, 3].map(acknowledgement);
    messagesCheckAgain.toEqual(expect.arrayContaining(sequences));
    link.peer.send(JSON.stringify({ ...alice, sequence: 4, previousSequence: 1, text: 'Still recovering' }));

    /** Confirm the remaining thread progressed after duplicate delivery. */
    function hasRecovered()
    {
      return fixture.messages.length === 5;
    }
    await until(hasRecovered, 1_000);
    const atCheck = expect(fixture.messages.at(-1));
    atCheck.toEqual({ type: SessionFrame.Ack, sequence: 4 });
    const lifecycle: StoredEvent[] = [];
    for await (const row of fixture.store.readStream(computerStream))
      lifecycle.push(row);
    const mapCheck = expect(lifecycle.map(reportType));
    mapCheck.toEqual([SharedEvent.ComputerClosed]);
    const bob = await chatHistory(fixture.store, 'test', ActorId.Bob);
    const reports = bob.filter(reported);
    const filterCheck = expect(reports.map(sequenceOf));
    filterCheck.toEqual([2, 3]);
    const refused = socketClose(link.peer);
    link.peer.send(JSON.stringify({ ...start, threadId: 'forged' }));
    const [code, reason] = await refused;
    const refusedCheck = expect({ code, reason: reason.toString() });
    refusedCheck.toEqual({ code: 1008, reason: alreadyUsed });
    assert.equal(fixture.messages.length, 5);
  } finally {
    link?.socket.terminate();
    await link?.settled();
    await fixture.close();
  }
}
it.each([true, false])(
  'acknowledges completed-start duplicates and keeps other threads recovering (lifecycle closed: %s)',
  acknowledgeDuplicates);

/** Keep only the saved messages that the Computer reported. */
function reported(row: StoredEvent)
{
  return row.event.report;
}

/** Read the original Computer sequence from a saved message. */
function sequenceOf(row: StoredEvent)
{
  return row.event.report?.sequence;
}

/** Compare lifecycle events in the order they were recorded. */
function reportType(row: StoredEvent)
{
  return row.event.type;
}

/** Read older per-chat journals in global Computer order. */
async function replaysOlderJournal()
{
  const fixture = await replayFixture();
  const computer = await legacyChannel();
  const options = { silo: 'test', store: fixture.store };
  const input = { ...fixture.context, url: computer.url, bearer: 'test' };
  let link = await connectBridge(options, input);

  /** Wait for the journal to reach the expected saved position. */
  async function journalReceived()
  {
    const position = await reportPosition(fixture.store, 'test', computerIdExample);
    return position === 4 || link.socket.readyState === WebSocket.CLOSED;
  }

  try {
    await until(journalReceived, 2000);
    const before = expect(link.socket.readyState);
    before.toBe(link.socket.OPEN);
    const position = await reportPosition(fixture.store, 'test', computerIdExample);
    const finalSequence = expect(position);
    finalSequence.toBe(4);
    link.socket.terminate();
    await once(link.socket, 'close');
    await link.settled();
    link = await connectBridge(options, input);
    const expected = [[ActorId.Alice, [1, 3]], [ActorId.Bob, [2, 4]]] as const;
    for (const [conversationId, sequences] of expected) {
      const history = await chatHistory(fixture.store, 'test', conversationId);
      const reports = history.filter(reported);
      const saved = reports.map(sequenceOf);
      const actual = expect(saved);
      actual.toEqual(sequences);
    }
    const after = expect(link.socket.readyState);
    after.toBe(link.socket.OPEN);
  } finally {
    link.socket.terminate();
    await link.settled();
    await computer.close();
    await fixture.close();
    await computer.remove();
  }
}
it('replays an older Alice/Bob journal in its global computer sequence', replaysOlderJournal);

/** Reconnect after credentials expire and deliver the pending message only once. */
async function deliversAfterExpiry()
{
  const fixture = await replayFixture([ActorId.Alice]);
  const dbs = await databases();
  const stop = new AbortController();
  const tokens = await bridgeTokens(fixture);
  const loggerLines: string[] = [];

  /** Keep the public log output available for a privacy check. */
  function write(line: string)
  {
    loggerLines.push(line);
  }
  const settings = { level: 'info', destination: { write } } as const;
  const logger = createLogger('bridge-expiry', settings);
  const db = pgDb(dbs.queue);
  const runner = new ProjectionRunner(db, fixture.store, logger);
  await runner.initialise(conversations);
  await runner.run(conversations);
  await publishReadyComputer(fixture.store);
  const computer = await expiryChannel(fixture.directory);
  const options = { silo: 'test', store: fixture.store, db };
  const work = watchBridges(options, tokens, computer.kube, computer.proxyUrl, stop.signal, logger);

  /** Wait for all the reports sent by this Computer. */
  async function reportsReceived()
  {
    const position = await reportPosition(fixture.store, 'test', computerIdExample);
    return position === 2;
  }
  try {
    await expectReplacement(computer);
    await finishHeldTurn(computer);
    await until(reportsReceived, 2000);
    const rows = await chatHistory(fixture.store, 'test', ActorId.Alice);
    const reports = rows.filter(reported);
    const eventTypes = reports.map(reportType);
    const types = expect(eventTypes);
    types.toEqual([BridgeExample.Started, BridgeExample.Completed]);
    const log = loggerLines.join('');
    const messages = expect(log);
    messages.not.toContain('Bridge recovery stopped');
  } finally {
    stop.abort();
    await work;
    await computer.close();
    await fixture.close();
    await dbs.close();
  }
}
it('reconnects after credential expiry and delivers the pending message once',
  deliversAfterExpiry, 30_000);

/** Report a missing sequence number without reconnecting or exposing rejected content. */
async function rejectsPermanentGap()
{
  const fixture = await replayFixture();
  const dbs = await databases();
  const stop = new AbortController();
  const tokens = await bridgeTokens(fixture);
  const loggerLines: string[] = [];

  /** Keep the public log output available for a privacy check. */
  function write(line: string)
  {
    loggerLines.push(line);
  }
  const destination = { write };
  const logger = createLogger('bridge-rejection', { level: 'info', destination });
  const db = pgDb(dbs.queue);
  const runner = new ProjectionRunner(db, fixture.store, logger);
  await runner.initialise(conversations);
  await runner.run(conversations);
  let sequence = 0;
  for (const type of [SharedEvent.ComputerClaimed, SharedEvent.ComputerReady]) {
    const result = await fixture.store.append({ expectedSequence: sequence, event: { id: type,
      commandId: type, type,
      silo: 'test', subject: computerStream, source: 'test', principal: { kind: MessageField.System,
        id: 'test' }, time: new Date().toISOString(),
      data: { computerId: computerIdExample, assistantId: assistantIdExample, generation: 1,
        ...(type === SharedEvent.ComputerClaimed ? { tokenId: 'token:test' } : { podUid: 'pod' }) } } });
    if (result.status !== WorkStatus.Appended)
      throw new Error('Computer fixture failed');
    sequence = result.sequence;
  }
  let connections = 0;
  const closed: { code: number; reason: string }[] = [];

  /** Count reconnects and send a report with the first sequence number missing. */
  function connectedComputer(socket: WebSocket)
  {
    connections++;

    /** Keep the closure status that explains the permanently refused report. */
    function noteClose(code: number, reason: Buffer)
    {
      closed.push({ code, reason: reason.toString() });
    }

    /** Skip the first report so the server must reject the sequence. */
    function sendSecondReport()
    {
      const report = { sequence: 2, conversationId: ActorId.Alice, turnId: aliceTurn,
        assistantId: assistantIdExample, type: SharedEvent.MessageDelta, messageId: 'reply',
        text: 'Private rejected content' };
      socket.send(JSON.stringify(report));
    }
    socket.once('close', noteClose);
    socket.once('message', sendSecondReport);
  }

  /** Wait for the rejected link to close before inspecting the recorded reason. */
  function hasClosed()
  {
    return closed.length > 0;
  }
  fixture.wss.on('connection', connectedComputer);
  const kube = new SandboxClient('/unused-test-kubeconfig', 'test');
  const credentialsSpy = vi.spyOn(kube, 'credentials');
  credentialsSpy.mockResolvedValue(undefined);
  const work = watchBridges({ silo: 'test', store: fixture.store, db }, tokens, kube, fixture.url,
    stop.signal, logger);
  try {
    await until(hasClosed, 2_000);
    const responseCheck = expect(closed[0]);
    responseCheck.toEqual({ code: 1008, reason: missingReport });
    await delay(800); // More than three watcher polls: a permanent refusal must not reconnect.
    assert.equal(connections, 1);
    const joinCheck = expect(loggerLines.join(''));
    joinCheck.toContain(missingReport);
    const joinCheckAgain = expect(loggerLines.join(''));
    joinCheckAgain.not.toContain('Private rejected content');
  } finally {
    stop.abort();
    await work;
    await fixture.close();
    await dbs.close();
  }
}
it('surfaces a permanent report rejection and stops automatic reconnect attempts',
  rejectsPermanentGap);

/** Wake a second conversation while the first conversation’s archive cannot be read. */
async function wakeOtherConversation()
{
  const fixture = await replayFixture();
  const dbs = await databases();
  const stop = new AbortController();
  const tokens = await bridgeTokens(fixture);
  const db = pgDb(dbs.queue);
  const runner = new ProjectionRunner(db, fixture.store, createLogger('bridge-wake'));
  await runner.initialise(conversations);
  await runner.run(conversations);
  for (const [type, extra] of [
    [SharedEvent.ComputerClaimed, { tokenId: 'token:initial', generation: 1 }],
    [SharedEvent.ComputerReady, { generation: 1, podUid: 'old-pod' }],
  ] as const) {
    const previous = await history(fixture.store, computerStream);
    const expectedSequence = previous.at(-1)?.sequence ?? 0;
    const result = await fixture.store.append({ expectedSequence,
      event: { id: type, commandId: type, type, silo: 'test', subject: computerStream, source: 'test',
        time: new Date().toISOString(),
        principal: { kind: MessageField.System, id: 'test' }, data: { computerId: computerIdExample,
          assistantId: assistantIdExample, ...extra } } });
    if (result.status !== WorkStatus.Appended)
      throw new Error('Computer fixture failed');
  }
  const events = await history(fixture.store, computerStream);
  const ready = events.at(-1)?.event;
  assert.ok(ready);
  const started = { sequence: 1, previousSequence: 0, conversationId: ActorId.Alice, turnId: aliceTurn,
    assistantId: assistantIdExample, type: SharedEvent.TurnStarted, threadId: 'alice-thread' };
  const completed = { ...started, sequence: 2, previousSequence: 1, type: SharedEvent.TurnCompleted };
  await recordReport(fixture.store, fixture.context, started);
  await recordReport(fixture.store, fixture.context, completed);
  await turnCommand(fixture.store, fixture.context, { ...completed, status: WorkStatus.Completed });
  await suspendComputer(fixture.store, { ...fixture.context, latest: ready, ready });
  const blocked = Promise.withResolvers<void>();
  let archiveReads = 0;
  const read = fixture.store.readStream.bind(fixture.store);
  // The first snapshot is available; later archive reads are stalled at the NATS boundary.

  /** Let the first snapshot through and suspend any attempt to load it twice. */
  async function* stallArchive(...args: Parameters<typeof read>)
  {
    if (args[0] === aliceChat) {
      archiveReads++;
      if (archiveReads > 1)
        await blocked.promise;
    }
    yield* read(...args);
  }
  const reading = vi.spyOn(fixture.store, 'readStream');
  reading.mockImplementation(stallArchive);
  const kube = new SandboxClient('/unused-test-kubeconfig', 'test');
  const credentialsSpy = vi.spyOn(kube, 'credentials');
  credentialsSpy.mockResolvedValue(undefined);
  const work = watchBridges({ silo: 'test', store: fixture.store, db }, tokens, kube, fixture.url,
    stop.signal);
  try {
    /** Confirm the Computer is waking before reporting that it is ready again. */
    async function resumed()
    {
      const current = await history(fixture.store, computerStream);
      return current.at(-1)?.event.type === resumedComputer;
    }
    await until(resumed, 3_000);
    const resumedEvents = await history(fixture.store, computerStream);
    const latest = resumedEvents.at(-1);
    assert.ok(latest);
    const result = await fixture.store.append({ expectedSequence: latest.sequence,
      event: { ...ready, id: 'new-ready', commandId: 'new-ready',
        data: { computerId: computerIdExample, assistantId: assistantIdExample, generation: 1,
        podUid: 'new-pod' } } });
    assert.equal(result.status, WorkStatus.Appended);

    /** Check whether the waiting request reached Bob’s Computer. */
    function bobReceivedMessage()
    {
      return fixture.messages.some(isBobTurn);
    }

    /** Select the turn sent to Bob while Alice’s archive is delayed. */
    function isBobTurn(message: AssistantReply)
    {
      return message.id === bobTurn;
    }
    await until(bobReceivedMessage, 3000);
    assert.equal(archiveReads, 1);

    /** Count final Computer reports to catch a second close of the same turn. */
    function isClosedTurn(row: StoredEvent)
    {
      return row.event.type === SharedEvent.ComputerClosed;
    }
    const current = await history(fixture.store, computerStream);
    assert.equal(current.filter(isClosedTurn).length, 1);
  } finally {
    blocked.resolve();
    stop.abort();
    await work;
    reading.mockRestore();
    vi.restoreAllMocks();
    await fixture.close();
    await dbs.close();
  }
}
it('wakes another conversation without rereading the archive of an already closed turn',
  wakeOtherConversation);
