/** @file Verify that a lost bridge reply cannot expose context from a private Memory turn. */

import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createHash } from 'node:crypto';
import { WebSocketServer, type RawData } from 'ws';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { z } from 'zod';

import { conversationUtteranceSchema } from '@opencrane/events-conversations-prose';
import { createEventStore, type EventStore } from '@opencrane/event-store/jetstream';
import { event, natsFixture } from '@opencrane/nats-broker-fixture';
import { memoryContextRecordedEventSchema } from '@opencrane/events-memory-context';
import { databases, until } from '@opencrane/authz-fixture';
import { readConversation } from '@opencrane/projections-conversations-feed/reading';
import { conversations } from '@opencrane/projections-conversations-feed';
import { pgDb } from '@opencrane/projections-database/postgres';
import { ProjectionRunner } from '@opencrane/projections/runner';
import { createLogger } from '@opencrane/observability';
import { chatCommand, chatHistory } from '@opencrane/conversations-writes';

import { connectBridge } from '../../../src/chat/bridge.ts';
import { recordBridgeReports, reportPosition } from '../../../src/chat/reports/reports.ts';
import { ActorId, SharedEvent } from '../../conversations/examples.ts';
import { ContextExample } from './examples.ts';

const initialLoad = 'initial';

let nats: Awaited<ReturnType<typeof natsFixture>>;
let sockets: WebSocketServer;
let link: Awaited<ReturnType<typeof connectBridge>>;
let peer: import('ws').WebSocket;
const messageFrame = z.object({ type: z.string() });
const bridgeReply = messageFrame.catchall(z.json());
const closeDetails = z.tuple([z.number(), z.instanceof(Buffer)]);
let replies: z.output<typeof bridgeReply>[];
let url: string;
const canary = 'Private bridge reply canary';
const context = { silo: 'test', computerId: 'computer', assistantId: 'assistant' };

/** Decode the complete bridge reply so the test can detect leaked fields. */
function receive(raw: RawData)
{
  if (!Buffer.isBuffer(raw)) {
    throw new Error('Unexpected test frame');
  }
  const reply = bridgeReply.parse(JSON.parse(raw.toString()));
  replies.push(reply);
}
/** Start waiting for the socket before Server opens the bridge. */
async function waitForConnection()
{
  await once(sockets, 'connection');
}

/** Check that a rejected bridge write ends with a WebSocket close frame. */
async function closeCode()
{
  const details = closeDetails.parse(await once(peer, 'close'));
  return details[0];
}

/** Connect Server and capture every reply, including fields that must stay private. */
async function connect(store: EventStore = nats.store)
{
  const connected = waitForConnection();
  const options = { ...context, store };
  const input = { ...context, url, bearer: 'test' };
  link = await connectBridge(options, input);
  await connected;
  peer = [...sockets.clients][0]!;
  peer.on('message', receive);
}

/** Save two independent requests and attach Memory to only the first one. */
async function prepare()
{
  replies = [];
  nats = await natsFixture();
  const assistant = { assistantId: 'assistant', kind: ContextExample.Shared, ownerId: 'sales' };
  const created = { ...event('assistant', 'assistant-assistant', SharedEvent.AssistantCreated),
    data: assistant };
  await nats.seed([created]);
  for (const memberId of [ActorId.Alice, ActorId.Bob]) {

    const owner = { silo: 'test', memberId };
    const creation = { id: `create-${memberId}`, conversationId: memberId,
      assistantId: 'assistant' };
    await chatCommand(nats.store, owner, creation);
    const message = { id: `turn-${memberId}`, conversationId: memberId,
      text: `${memberId} independent question` };
    await chatCommand(nats.store, owner, message);
  }
  const data = { conversationId: ActorId.Alice, turnId: 'turn-alice', requesterId: ActorId.Alice,
    assistantId: 'assistant', computerId: 'computer', generation: 1, threadId: 'thread',
    inputGeneration: 'input', projectionGeneration: '1', action: ContextExample.Prepared, delivery: null,
    callDigest: null, dispatchDigest: null, additions: [], scopePositions: [],
    byteCount: 0, hasOmissions: false, reason: ContextExample.Empty };
  const saved = { ...event('memory', 'conversation-alice', ContextExample.Recorded),
    source: 'opencrane-server', data };
  await nats.seed([memoryContextRecordedEventSchema.parse(saved)]);
  sockets = new WebSocketServer({ host: '127.0.0.1', port: 0 });
  await once(sockets, 'listening');
  const address = sockets.address();
  if (!address || typeof address === 'string') {
    throw new Error('Missing test address');
  }
  url = `ws://127.0.0.1:${address.port}`;
  await connect();
}

/** Release the socket, bridge and event store after each case. */
async function close()
{
  vi.restoreAllMocks();
  link?.socket.terminate();
  peer?.terminate();
  await link?.settled();
  sockets?.close();
  await nats?.close();
}
beforeEach(prepare);
afterEach(close);

/** Build a Computer output report containing a recognisable private value. */
function report(type: string = ContextExample.Delta, sequence = 1, memberId: string = ActorId.Alice)
{
  return { sequence, previousSequence: sequence - 1, conversationId: memberId,
    turnId: `turn-${memberId}`, assistantId: 'assistant', requesterId: memberId,
    messageId: 'reply', type, text: canary };
}

/** Wait for the matching acknowledgement or an explicit socket closure. */
async function send(value: ReturnType<typeof report>)
{
  const previous = replies.length;
  peer.send(JSON.stringify(value));

  /** Check that the reply arrived after the report under test. */
  function replied()
  {
    const reply = replies.at(-1);
    const acknowledged = replies.length > previous && reply?.type === ContextExample.Acknowledged;
    return acknowledged || link.socket.readyState === link.socket.CLOSED;
  }
  await until(replied, 5000);
  assert.equal(link.rejection, undefined);
  const atCheck = expect(replies.at(-1));
  atCheck.toEqual({ type: ContextExample.Acknowledged, sequence: value.sequence });
}

/** Select reports recorded for a Computer output sequence. */
function hasReport(row: Awaited<ReturnType<typeof chatHistory>>[number])
{
  return row.event.report !== undefined;
}

/** Read the reports saved for the selected requester. */
async function savedReports()
{
  const cold = await createEventStore(nats.connection);
  const rows = await chatHistory(cold, 'test', ActorId.Alice);
  return rows.filter(hasReport);
}

/** Confirm delivery while replacing private prose with an output loss record. */
async function acknowledgesUnavailableOutput()
{
  const value = report();
  await send(value);
  await send(value);
  const saved = await savedReports();
  assert.equal(saved.length, 1);
  assert.equal(saved[0]?.event.type, ContextExample.OutputLost);
  const dataCheck = expect(saved[0]?.event.data);
  dataCheck.toEqual({ conversationId: ActorId.Alice, turnId: 'turn-alice' });
  // Check the known digest of the text-free report, independent of incoming reply bytes.
  const expectedLossDigest = '4085714351236783928b4bd9f10ec54eba4addeb0ced8cc9dc00d8bf0714a9e5';
  assert.equal(saved[0]?.event.report?.digest, expectedLossDigest);
  const hash = createHash('sha256');
  hash.update(JSON.stringify(value));
  const stringifyCheck = expect(JSON.stringify(saved));
  stringifyCheck.not.toContain(hash.digest('hex'));
  assert.doesNotMatch(JSON.stringify([saved, replies]), /ciphertext|Private bridge reply canary/u);
}
it('acknowledges private output and duplicate reports with one text-free unavailable record',
  acknowledgesUnavailableOutput);

/** Keep output private after a load, a withdrawal or the end of a turn. */
async function losesEveryMemoryState(action: typeof ContextExample.Loaded | typeof ContextExample.Invalidated | typeof ContextExample.Ended)
{
  const rows = await chatHistory(nats.store, 'test', ActorId.Alice);
  const prepared = memoryContextRecordedEventSchema.parse(rows.at(-1)!.event);
  const data = { ...prepared.data, action };
  if (action === ContextExample.Loaded) {
    data.delivery = initialLoad;
  }
  if (action === ContextExample.Invalidated) {
    data.reason = ContextExample.Changed;
  }
  if (action === ContextExample.Ended) {
    data.reason = ContextExample.Ended;
  }
  const saved = { ...prepared, id: action, commandId: action, data };
  await nats.seed([memoryContextRecordedEventSchema.parse(saved)]);
  await send(report(SharedEvent.MessageCompleted));
  await send(report('agent.reasoning_summarised', 2));
  const reports = await savedReports();
  assert.equal(reports.length, 2);
  for (const row of reports) {
    assert.equal(row.event.type, ContextExample.OutputLost);
  }
  assert.doesNotMatch(JSON.stringify(reports), /ciphertext|Private bridge reply canary/u);
}
it.each([ContextExample.Loaded, ContextExample.Invalidated, ContextExample.Ended] as const)(
  'records only unavailable output for %s memory', losesEveryMemoryState);

/** Replay the original output loss after the first acknowledgement goes missing. */
async function recoversLostAcknowledgement()
{
  const append = nats.store.append.bind(nats.store);

  /** Save the record before simulating a lost reply. */
  async function loseAcknowledgement(command: Parameters<typeof append>[0]): Promise<never>
  {
    await append(command);
    throw new Error('Test loses acknowledgement');
  }
  const appendSpy = vi.spyOn(nats.store, 'append');
  appendSpy.mockImplementationOnce(loseAcknowledgement);
  const closed = closeCode();
  peer.send(JSON.stringify(report()));
  assert.equal(await closed, 1011);
  await link.settled();
  const cold = await createEventStore(nats.connection);
  await connect(cold);
  await send(report());
  const changed = { ...report(), text: 'Different discarded text' };
  await send(changed);
  assert.equal((await savedReports()).length, 1);
  assert.equal(await reportPosition(cold, 'test', 'computer'), 1);
  assert.doesNotMatch(JSON.stringify(replies), /Private bridge reply canary|Different discarded/u);
}
it('reconciles an uncertain save after reconnect without remembering or hashing private bytes',
  recoversLostAcknowledgement);

/** Let the other requester retain their own answer. */
async function keepsOtherRequesterDurable()
{
  await send(report());
  const bob = { ...report(SharedEvent.MessageCompleted, 2, ActorId.Bob), previousSequence: 0,
    text: 'Bob memory-free answer' };
  await send(bob);
  const rows = await chatHistory(nats.store, 'test', ActorId.Bob);
  const saved = rows.filter(hasReport);
  assert.strictEqual(conversationUtteranceSchema.parse(saved[0]!.event.data), 'Bob memory-free answer');
  const alice = await chatHistory(nats.store, 'test', ActorId.Alice);
  assert.strictEqual(conversationUtteranceSchema.parse(alice[1]!.event.data), 'alice independent question');
  assert.strictEqual(conversationUtteranceSchema.parse(rows[1]!.event.data), 'bob independent question');
  const storage = await databases();
  try {
    const db = pgDb(storage.queue);
    let logs = '';

    /** Record the conversation history for checking which replies survive replay. */
    function write(line: string)
    {
      logs += line;
    }
    const loggerOptions = { level: 'info', destination: { write } };
    const logger = createLogger('private-output-projection', loggerOptions);
    const runner = new ProjectionRunner(db, nats.reader, logger);
    await runner.initialise(conversations);
    await runner.run(conversations);
    await runner.rebuild(conversations);
    const projected = await readConversation(db, 'test', ActorId.Alice);
    const atCheck = expect(projected.rows.at(-1));
    atCheck.toMatchObject({ type: ContextExample.OutputLost,
      data: { conversationId: ActorId.Alice, turnId: 'turn-alice' } });
    const serialised = JSON.stringify(projected);
    const serialisedCheck = expect(serialised);
    serialisedCheck.not.toContain(canary);
    const hash = createHash('sha256');
    hash.update(canary);
    const serialisedCheckAgain = expect(serialised);
    serialisedCheckAgain.not.toContain(hash.digest('hex'));
    const logsCheck = expect(logs);
    logsCheck.not.toContain(canary);
  } finally {
    await storage.close();
  }
}
it('keeps human messages and another requester’s memory-free reply durable after projection replay',
  keepsOtherRequesterDurable);

/** Keep the queued reports in order while the first write is held. */
async function consumesQueuedBatchAfterLoss()
{
  const entered = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  const append = nats.store.append.bind(nats.store);

  /** Delay the selected write until the rest of the batch arrives. */
  async function hold(command: Parameters<typeof append>[0])
  {
    entered.resolve();
    await release.promise;
    return append(command);
  }
  const appendSpy = vi.spyOn(nats.store, 'append');
  appendSpy.mockImplementationOnce(hold);
  try {
    peer.send(JSON.stringify(report()));
    await entered.promise;
    for (let sequence = 2; sequence <= 4; sequence++) {
      peer.send(JSON.stringify(report(ContextExample.Delta, sequence)));
    }
    const closed = closeCode();
    peer.close();
    await closed;
    release.resolve();
    await link.settled();
    const cold = await createEventStore(nats.connection);
    assert.equal(await reportPosition(cold, 'test', 'computer'), 4);
    await connect(cold);
    for (let sequence = 1; sequence <= 4; sequence++) {
      await send(report(ContextExample.Delta, sequence));
    }
    const saved = await savedReports();
    assert.equal(saved.length, 4);
    assert.doesNotMatch(JSON.stringify(saved), /ciphertext|Private bridge reply canary/u);
  } finally {
    release.resolve();
  }
}
it('consumes queued private deltas after socket loss and only restores unavailable records',
  consumesQueuedBatchAfterLoss);

/** Reject malformed reports even when their original output would be hidden. */
async function refusesInvalidReports()
{
  const mismatches = [
    { ...report(), requesterId: ActorId.Bob },
    { ...report(), assistantId: 'other' },
    { ...report(), previousSequence: 2 },
    { ...report(ContextExample.Completed) },
    { ...report(), commandDigest: 'a'.repeat(64) },
  ];
  for (const invalid of mismatches) {
    await assert.rejects(recordBridgeReports(nats.store, context, [invalid]), Error);
  }
  const savedReportsCheck = expect(await savedReports());
  savedReportsCheck.toEqual([]);
}
it('keeps identity, ordering, terminal-text and command-hash refusals', refusesInvalidReports);

/** Continue from the saved reports after an acknowledgement goes missing. */
async function recoversPartlySavedBatch()
{
  const values = [report(), report(ContextExample.Delta, 2), report(ContextExample.Delta, 3)];
  const append = nats.store.append.bind(nats.store);
  let calls = 0;

  /** Save both reports and lose the second acknowledgement. */
  async function loseSecondAcknowledgement(command: Parameters<typeof append>[0])
  {
    const saved = await append(command);
    calls++;
    if (calls === 2) {
      throw new Error('Test loses second acknowledgement');
    }
    return saved;
  }
  const appendSpy = vi.spyOn(nats.store, 'append');
  appendSpy.mockImplementation(loseSecondAcknowledgement);
  await assert.rejects(recordBridgeReports(nats.store, context, values),
    /Test loses second acknowledgement/u);
  const cold = await createEventStore(nats.connection);
  assert.equal(await recordBridgeReports(cold, context, values), 'recorded');
  assert.equal(await recordBridgeReports(cold, context, values), 'duplicate');
  assert.equal(await reportPosition(cold, 'test', 'computer'), 3);
  const saved = await savedReports();
  assert.equal(saved.length, 3);
  assert.doesNotMatch(JSON.stringify(saved), /ciphertext|Private bridge reply canary/u);
}
it('reconciles a partly saved batch without gaps or duplicate loss records', recoversPartlySavedBatch);
