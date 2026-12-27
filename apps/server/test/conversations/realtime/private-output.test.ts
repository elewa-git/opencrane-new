/** @file Check that only the original browser receives and clears each private reply. */

import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { dirname } from 'node:path';
import { WebSocket, WebSocketServer } from 'ws';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { z } from 'zod';

import type { EventPayload } from '@opencrane/events-definitions/types';
import { encodeSession } from '@opencrane/auth/session';
import { testAuthConfig } from '@opencrane/auth/testing/fixtures';
import { fixture } from '@opencrane/models/testing';
import { memoryContextRecordedEventSchema } from '@opencrane/events-memory-context';
import { memoryWrittenDataSchema } from '@opencrane/events/memory';
import { envelope } from '@opencrane/event-store/model-event';
import { history } from '@opencrane/event-store/event-history';
import { grantStream } from '@opencrane/authz/members';
import { connectMemberFeed } from '@opencrane/projections/postgres';
import { conversations, readConversation } from '@opencrane/projections/conversations';
import { computers } from '@opencrane/projections/computers';
import { memoryKeys } from '@opencrane/projections/memory-keys';
import { privateReplySchema } from '@opencrane/protocol-chat-feed';
import { serverMessageSchema } from '@opencrane/protocol-connection-socket';
import type { ServerMessage } from '@opencrane/protocol-connection-socket/types';

import { buildServer } from '../../../src/server.ts';
import { attachWebSocketServer } from '../../../src/realtime/websocket.ts';
import { connectBridge } from '../../../src/chat/bridge.ts';
import { socketClose } from '../../support/sockets/socket-close.ts';
import { socketInbox, readSocketMessage, socketMessage } from '../../support/sockets/socket-inbox.ts';
import { firstConnection } from '../../support/sockets/first-connection.ts';
import { scopeId } from '../../support/memory/delivery/initial-delivery-example.ts';
import {
  AccessRole, ActorId, SharedEvent, Execution, MessageField, SessionFrame, GrantResource,
  AccessCase, SessionContext, HttpMethod,
} from '../examples.ts';

const memberScopeExample = 'person';
const returnedBuffer = 'return';
const factId = 'fact';
const prepared = 'prepared';
const noContext = 'none';
const loadedContext = 'loaded';
const memoryContextSaved = 'agent.memory_context_recorded';
const firstChat = 'first';
const privateReply = 'private_reply';
const stopRequested = 'agent.turn_stop_requested';
const modelFailure = 'model_error';
const scopeRead = 'scope';
const positionReadBoundary = 'position';
const chatRead = 'conversation';
const firstStream = 'conversation-first';
const deadlineExpired = 'deadline';
const expiredSession = 'expiry';
const removed = 'removal';
const forgotten = 'forget';
const corrected = 'correct';
const disconnected = 'socket';
const slowReader = 'slow';
const unrelated = 'unrelated';
const privateCleared = 'private_output_cleared';
const revoked = 'revoke';
const memoryRead = 'memory_read';
const chatClosed = 'closed';

let setup: Awaited<ReturnType<typeof fixture>>;
let app: ReturnType<typeof buildServer>;
let feed: Awaited<ReturnType<typeof connectMemberFeed>>;
let wss: ReturnType<typeof attachWebSocketServer>;
let bridge: WebSocketServer;
let link: Awaited<ReturnType<typeof connectBridge>>;
let peer: WebSocket;
let address: string;
const clients: WebSocket[] = [];
const authOptions = { expectedOrgId: 'org-test' };
const config = testAuthConfig(authOptions);
const canary = 'Private completed reply — £';

/** Use the signed subject as the fixture member identifier. */
function memberId(_silo: string, _issuer: string, sub: string)
{
  return Promise.resolve(sub);
}

/** Start the private bridge, sign in two members and prepare Memory for each chat. */
async function initialise()
{
  setup = await fixture(2000, 20000, false, 'gpt-6-luna', true);
  await setup.runner.initialise(conversations);
  await setup.runner.initialise(computers);
  assert.ok(setup.databaseUrl);
  feed = await connectMemberFeed(setup.databaseUrl);
  const options = { silo: 'test', store: setup.nats.store, db: setup.db, binding: setup.binding,
    feed: { memberId } };
  const serverOptions = { chat: options };
  app = buildServer(config, serverOptions);
  const websocketOptions = { feed, binding: setup.binding, chat: options };
  wss = attachWebSocketServer(app.server, app.log, config, websocketOptions);
  const listenOptions = { host: '127.0.0.1', port: 0 };
  address = await app.listen(listenOptions);
  bridge = new WebSocketServer(listenOptions);
  await once(bridge, 'listening');
  const location = bridge.address();
  if (!location || typeof location === 'string')
    throw new Error('Missing bridge address');
  const connected = firstConnection(bridge);
  const bridgeOptions = { url: `ws://127.0.0.1:${location.port}`,
    assistantId: 'assistant', computerId: 'computer', bearer: 'fixture' };
  link = await connectBridge(options, bridgeOptions);
  peer = await connected;
  assert.ok(peer instanceof WebSocket);
  const resources = [[GrantResource.ToolServer, 'memory'], [memoryRead, scopeId]] as const;
  const recipients = [[AccessRole.Member, ActorId.Alice], ['assistant', 'assistant']] as const;
  for (const [resourceType, resourceId] of resources) {
    for (const [granteeKind, granteeId] of recipients) {
      const grant = { resourceType, resourceId, granteeKind, granteeId, grantedBy: ActorId.Alice };
      const subject = grantStream(resourceType, resourceId);
      const saved = await setup.append(subject, SharedEvent.GrantGiven, grant);
      await setup.auth.handler.handle(saved, setup.db);
    }
  }
  const keys = memoryKeys(dirname(setup.nats.env().NATS_CA_FILE));
  const identity = { silo: 'test', scopeId, scopeKind: memberScopeExample,
    ownerId: ActorId.Alice, memoryId: factId, revision: 1 } satisfies Parameters<typeof keys.provision>[0];
  keys.provision(identity);
  const fact = { scopeId, scopeKind: memberScopeExample, ownerId: ActorId.Alice, memoryId: factId, revision: 1,
    schemaVersion: 1, kind: factId, pinned: true,
    expiresAt: new Date(Date.now() + 90_000).toISOString(), sources: [], dependsOn: [],
    ...keys.encrypt(identity, 'A remembered fact') };
  await setup.append(`scope-${scopeId}`, 'memory.written', fact);
  await session(firstChat);
  await session('second');
  const bob = { memberId: ActorId.Bob, email: 'bob@example.test', displayName: 'Bob',
    role: AccessRole.Member };
  const joined = await setup.append('member-bob', SharedEvent.MemberJoined, bob);
  await setup.auth.handler.handle(joined, setup.db);
  const membership = { teamId: AccessCase.Sales, memberId: ActorId.Bob, addedBy: ActorId.Alice };
  await setup.append('team-sales', 'team.member_added', membership);
  await session(ActorId.Bob, ActorId.Bob);
  await setup.runner.run(conversations);
  await setup.runner.run(computers);
}

/** Save a conversation and the turn whose Memory will be delivered. */
async function session(conversationId: string, requesterId: string = ActorId.Alice)
{
  const conversation = { conversationId, createdBy: requesterId, assistantId: 'assistant',
    mode: SessionContext.Agent, payingGroupId: AccessCase.Sales };
  const subject = `conversation-${conversationId}`;
  await setup.append(subject, SharedEvent.ConversationCreated, conversation);
  const messageData = { conversationId, authorId: requesterId, authorKind: MessageField.Human,
    contentType: MessageField.Text, ...({ utterance: 'Human request' }) };
  const message = envelope('test', subject, SharedEvent.MessagePosted, messageData);
  const messages = [{ ...message, id: conversationId, commandId: conversationId }];
  await setup.nats.seed(messages);
  const start = { conversationId, turnId: conversationId, requesterId, assistantId: 'assistant',
    computerId: 'computer', threadId: conversationId,
    executionMode: Execution.Restricted, payingGroupId: AccessCase.Sales, task: 'chat_turn' as const };
  await setup.append('computer-assistant', SharedEvent.ComputerStarted, start);
  const observed = { type: SharedEvent.TurnStarted, sequence: 1, conversationId,
    turnId: conversationId, threadId: conversationId };
  link.memory.observe(observed);
  await link.memory.accept(observed, start);
  const data = { conversationId, turnId: conversationId, requesterId, assistantId: 'assistant',
    computerId: 'computer', threadId: conversationId, generation: 1, inputGeneration: 'input',
    projectionGeneration: '1', action: prepared, delivery: null, callDigest: null,
    dispatchDigest: null, additions: [], scopePositions: [], byteCount: 0,
    hasOmissions: false, reason: noContext };
  await contextRecord(conversationId, data);
  const reference = { scopeId, memoryId: factId, revision: 1 };
  const scopePosition = { scopeId, position: await setup.nats.store.head(`scope-${scopeId}`) };
  const loaded = { ...data, action: loadedContext, delivery: 'initial',
    additions: requesterId === ActorId.Alice ? [reference] : [], scopePositions: [scopePosition] };
  await contextRecord(conversationId, loaded);
}

/** Save the exact Memory context that an authorised Computer may use. */
async function contextRecord(conversationId: string, data: EventPayload)
{
  const id = randomUUID();
  const records = [{ id, commandId: id, type: memoryContextSaved,
    silo: 'test', subject: `conversation-${conversationId}`, source: 'opencrane-server',
    time: new Date().toISOString(), correlation: {},
    principal: { kind: MessageField.System, id: 'server' }, data }];
  await setup.nats.seed(records);
}

/** Close the local browsers, bridge and event log after each delivery attempt. */
async function cleanup()
{
  vi.restoreAllMocks();
  for (const client of clients.splice(0))
    client.terminate();
  link?.socket.terminate();
  peer?.terminate();
  await link?.settled();
  bridge?.close();
  wss?.close();
  await app?.close();
  await feed?.close();
  await setup?.close();
}
beforeEach(initialise, 60_000);
afterEach(cleanup, 30_000);

/** Return only after the browser can receive frames for this conversation. */
async function subscribe(conversationId: string = firstChat, sub: string = ActorId.Alice, cookie?: string)
{
  const session = { sub, orgId: 'org-test', roles: [], authTime: 0,
    exp: Math.floor(Date.now() / 1000) + 3600 };
  const headers = { cookie: cookie ?? `${config.cookieName}=${encodeSession(config, session)}`,
    origin: new URL(config.redirectUri).origin };
  const websocketOptions = { headers };
  const socket = new WebSocket(`${address.replace('http:', 'ws:')}/ws`, websocketOptions);
  clients.push(socket);
  const { frames, receive } = socketInbox(serverMessageSchema);
  socket.on('message', receive);
  await once(socket, 'open');
  const subscription = { type: SessionFrame.Subscribe, topic: chatRead, conversationId, since: 0 };
  const encoded = JSON.stringify(subscription);
  socket.send(encoded);

  /** Wait for the subscription to be acknowledged before sending private text. */
  function ready()
  {

    /** Recognise the Server frame that ends replay. */
    function readyForChat(frame: ServerMessage)
    {
      return frame.type === SessionFrame.Ready;
    }
    assert.ok(frames.some(readyForChat));
  }
  await vi.waitFor(ready);
  return { socket, frames, headers };
}

/** Build one Computer reply that must never be replayed to a later subscriber. */
function report()
{
  return { type: privateReply, conversationId: firstChat, turnId: firstChat, threadId: firstChat,
    generation: 1, inputGeneration: 'input', sequence: 1, previousSequence: 0, text: canary };
}
const acknowledgement = z.strictObject({ type: z.literal(SessionFrame.Ack), sequence: z.number() });

/** Read one checked reply or reject a close before the Computer has an acknowledgement. */
async function nextReceipt()
{
  const [bytes] = socketMessage.parse(await Promise.race([
    once(peer, 'message'), socketClose(peer),
  ]));
  return readSocketMessage(bytes, acknowledgement);
}

/** Deliver the report and require an acknowledgement at the matching position. */
async function send(value = report())
{
  const response = nextReceipt();
  peer.send(JSON.stringify(value));
  const receipt = await response;
  assert.deepEqual(receipt, { type: SessionFrame.Ack, sequence: value.sequence });
  await link.settled();
}

/** Collect private replies without including the acknowledgement or clearance. */
function privateFrames(frames: ServerMessage[])
{

  /** Recognise a private reply in the checked Server messages. */
  function privateFrame(frame: ServerMessage)
  {
    return frame.type === privateReply;
  }
  return frames.filter(privateFrame);
}
async function isolatesAndConsumes()
{
  const first = await subscribe();
  const second = await subscribe('second');
  const bob = await subscribe(ActorId.Bob, ActorId.Bob);
  await send();

  /** Require the original browser to receive exactly one reply. */
  function delivered()
  {
    assert.equal(privateFrames(first.frames).length, 1);
  }
  await vi.waitFor(delivered);
  const frame = privateFrames(first.frames)[0];
  const expectedFrame = { type: privateReply,
    conversationId: firstChat, turnId: firstChat, threadId: firstChat, inputGeneration: 'input',
    data: { text: canary, turnId: firstChat } };
  const parseCheck = expect(privateReplySchema.parse(frame));
  parseCheck.toMatchObject(expectedFrame);
  const frameCheck = expect(frame);
  frameCheck.not.toHaveProperty(positionReadBoundary);
  assert.deepEqual(privateFrames(second.frames), []);
  assert.deepEqual(privateFrames(bob.frames), []);
  await send();
  const duplicate = { ...report(), sequence: 2, previousSequence: 1 };
  await send(duplicate);
  assert.equal(privateFrames(first.frames).length, 1);
  const bobReport = { ...report(), conversationId: ActorId.Bob, turnId: ActorId.Bob,
    threadId: ActorId.Bob, sequence: 3 };
  await send(bobReport);
  const secondReport = { ...report(), conversationId: 'second', turnId: 'second',
    threadId: 'second', sequence: 4 };
  await send(secondReport);
  assert.equal(privateFrames(bob.frames).length, 1);
  assert.equal(privateFrames(second.frames).length, 1);
  assert.equal(privateFrames(first.frames).length, 1);
  await setup.runner.run(conversations);
  const stringifyCheck = expect(JSON.stringify(await readConversation(setup.db, 'test', firstChat)));
  stringifyCheck.not.toContain(canary);
  const rows = await history(setup.nats.store, firstStream, 'test');
  const stringifyCheckAgain = expect(JSON.stringify(rows));
  stringifyCheckAgain.not.toContain(canary);
  assert.equal(rows.at(-1)?.event.type, SharedEvent.OutputLost);
  first.socket.terminate();
  const reconnected = await subscribe();
  assert.deepEqual(privateFrames(reconnected.frames), []);
}
it('delivers once to the saved requester and exact session without saving or replaying bytes',
  isolatesAndConsumes);
async function refusesBinding(change: Partial<ReturnType<typeof report>>)
{
  const client = await subscribe();
  const changed = { ...report(), ...change };
  await send(changed);
  assert.deepEqual(privateFrames(client.frames), []);
}
it.each([{ threadId: 'second' }, { inputGeneration: 'late' }, { generation: 2 }])(
  'refuses a mismatched private binding %j', refusesBinding);
function strictNotification()
{
  const frame = { version: 1, topic: chatRead, type: privateReply,
    conversationId: firstChat, turnId: firstChat, threadId: firstChat, generation: 1,
    inputGeneration: 'input', data: { text: canary, turnId: firstChat } };
  assert.equal(privateReplySchema.safeParse(frame).success, true);
  const withPosition = { ...frame, position: 1 };
  assert.equal(privateReplySchema.safeParse(withPosition).success, false);
  const withSecret = { ...frame, data: { ...frame.data, secret: 'no' } };
  assert.equal(privateReplySchema.safeParse(withSecret).success, false);
}
it('checks a strict cursor-free notification using existing chat payload fields', strictNotification);

async function stopsDelivery(type: string)
{
  const client = await subscribe();
  const data = type === stopRequested
    ? { conversationId: firstChat, turnId: firstChat, requestedBy: ActorId.Alice }
    : { conversationId: firstChat, turnId: firstChat, reason: modelFailure };
  const completed = { conversationId: firstChat, turnId: firstChat };
  await setup.append(firstStream, type, type === SharedEvent.TurnCompleted ? completed : data);
  await send();
  assert.deepEqual(privateFrames(client.frames), []);
}
it.each([SharedEvent.TurnCompleted, SharedEvent.TurnFailed, stopRequested])(
  'clears a reply after %s', stopsDelivery);
async function noSubscriberReplay()
{
  await send();
  const client = await subscribe();
  await send();
  assert.deepEqual(privateFrames(client.frames), []);
}
it('does not deliver an earlier report to a new subscriber', noSubscriberReplay);

/** Interrupt a release with a change in access, a slow reader or unrelated chat activity. */
async function changeDuringRelease(kind: string, scope: string, client: WebSocket)
{
  if (kind === deadlineExpired) {
    const expired = performance.now() + 2001;
    const clock = vi.spyOn(performance, 'now');
    clock.mockReturnValue(expired);
  } else if (kind === expiredSession) {
    const clock = vi.spyOn(Date, 'now');
    clock.mockReturnValue(Date.now() + 120_000);
  } else if (kind === removed) {
    const removal = { memberId: ActorId.Alice, removedBy: AccessRole.Owner };
    await setup.append('member-alice', 'member.removed', removal);
  } else if (kind === forgotten) {
    const forget = { schemaVersion: 1, scopeId, scopeKind: memberScopeExample, ownerId: ActorId.Alice,
      memoryId: factId, revision: 2, expectedRevision: 1 };
    await setup.append(scope, 'memory.forgotten', forget);
  } else if (kind === corrected) {
    const rows = await history(setup.nats.store, scope, 'test');
    const data = memoryWrittenDataSchema.parse(rows[0]?.event.data);
    const correction = { ...data, revision: 2, expectedRevision: 1,
      supersedes: { memoryId: factId, revision: 1 }, reason: MessageField.Human };
    await setup.append(scope, 'memory.corrected', correction);
  } else if (kind === disconnected) {
    const closed = socketClose(client);
    client.terminate();
    await closed;
  } else if (kind === slowReader) {
    const subscriber = [...wss.clients][0];
    assert.ok(subscriber);
    const bufferedAmount = vi.spyOn(subscriber, 'bufferedAmount', 'get');
    bufferedAmount.mockReturnValue(64 * 1024);
  } else {
    const message = { conversationId: firstChat, authorId: ActorId.Alice, authorKind: MessageField.Human,
      contentType: MessageField.Text, ...({ utterance: 'An unrelated question' }) };
    await setup.append(firstStream, SharedEvent.MessagePosted, message);
  }
}

/** Apply an access change during the selected read and verify the saved bytes are cleared. */
async function releaseRace(kind: string, readNumber = 1, repeat = false,
  boundary: typeof scopeRead | typeof positionReadBoundary | typeof chatRead = scopeRead)
{
  const client = await subscribe();
  const buffers = vi.spyOn(Buffer, 'from');
  const scope = `scope-${scopeId}`;
  const scopePosition = await setup.nats.store.head(scope);
  const read = setup.nats.store.readStream.bind(setup.nats.store);
  let changed = false;
  let incrementalReads = 0;

  /** Record a change between the history read and its final position check. */
  async function* changeAfterRead(...args: Parameters<typeof read>)
  {
    yield* read(...args);
    const subject = boundary === chatRead ? firstStream : scope;
    if (args[0] !== subject || (args[1] ?? 0) <= scopePosition)
      return;
    if (boundary === chatRead && args[3] !== true)
      return;
    incrementalReads++;
    if (boundary === positionReadBoundary || incrementalReads < readNumber)
      return;
    await saveChange();
  }

  /** Apply one access change or repeat unrelated activity on every read. */
  async function saveChange()
  {
    if (changed && !repeat)
      return;
    changed = true;
    await changeDuringRelease(kind, scope, client.socket);
  }
  const streamRead = vi.spyOn(setup.nats.store, 'readStream');
  streamRead.mockImplementation(changeAfterRead);
  if (boundary === positionReadBoundary) {
    const head = setup.nats.store.head.bind(setup.nats.store);

    /** Return the earlier position after the parallel authority checks finish. */
    async function delayedPosition(...args: Parameters<typeof head>)
    {
      const position = await head(...args);
      if (args[0] === scope && incrementalReads >= readNumber && !changed) {
        // Hold the old response until the other parallel position reads have finished.

        /** Keep the stale position pending while the other reads complete. */
        function finishDelay(resolve: () => void)
        {
          setTimeout(resolve, 20);
        }
        await new Promise<void>(finishDelay);
        await saveChange();
      }
      return position;
    }
    const positionRead = vi.spyOn(setup.nats.store, 'head');
    positionRead.mockImplementation(delayedPosition);
  }
  await send();
  assert.equal(changed, true);
  assert.ok(incrementalReads >= readNumber);
  let cleared = false;
  const bufferCalls = buffers.mock.calls.entries();
  for (const [index, call] of bufferCalls) {
    if (call[0] !== canary)
      continue;
    const captured = buffers.mock.results[index];
    if (captured?.type !== returnedBuffer || !Buffer.isBuffer(captured.value))
      throw new Error('Missing retained buffer');
    const retained: Buffer = captured.value;
    assert.equal(retained.equals(Buffer.alloc(retained.length)), true);
    cleared = true;
  }
  assert.equal(cleared, true);
  assert.equal(privateFrames(client.frames).length, kind === unrelated ? 1 : 0);
}
async function firstReadRace(kind: string)
{
  await releaseRace(kind);
}
it.each([corrected, forgotten, expiredSession, removed, disconnected, slowReader, unrelated])(
  'rechecks and clears bytes when %s happens during the first incremental scope read', firstReadRace);
async function secondReadRace(kind: string)
{
  await releaseRace(kind, 2);
}
it.each([removed, corrected, forgotten])(
  'delivers no frame when %s is saved during the second incremental scope read', secondReadRace);
async function continuousUnrelatedMessages()
{
  await releaseRace(unrelated, 1, true);
}
it('delivers one frame with an unrelated message on every incremental scope read',
  continuousUnrelatedMessages);
async function positionReadRace(kind: string)
{
  await releaseRace(kind, 2, false, positionReadBoundary);
}
it.each([removed, corrected, forgotten])(
  'delivers no frame when %s is saved while the scope position response is held', positionReadRace);
async function continuousConversationMessages()
{
  await releaseRace(unrelated, 1, true, chatRead);
}
it('delivers one frame with an unrelated message on every incremental conversation read',
  continuousConversationMessages);
async function originalDeadline()
{
  await releaseRace(deadlineExpired, 2, false, positionReadBoundary);
}
it('refuses delivery when the original deadline expires during position reads', originalDeadline);
interface UntrustedClaim {
  requesterId?: string;
  assistantId?: string;
  text?: string;
}

async function refusesUntrustedReport(extra: UntrustedClaim)
{
  const client = await subscribe();
  const closed = socketClose(peer);
  const untrusted = { ...report(), ...extra };
  const encoded = JSON.stringify(untrusted);
  peer.send(encoded);
  assert.equal((await closed)[0], 1008);
  assert.deepEqual(privateFrames(client.frames), []);
}
it.each([{ requesterId: ActorId.Bob }, { assistantId: 'other' }, { text: '£'.repeat(24 * 1024) }])(
  'refuses identity claims and oversized UTF-8 replies', refusesUntrustedReport);

async function losesAppendReply()
{
  const client = await subscribe();
  const append = setup.nats.store.append.bind(setup.nats.store);

  /** Simulate loss of the acknowledgement after the append succeeds. */
  async function lose(command: Parameters<typeof append>[0]): Promise<never>
  {
    await append(command);
    throw new Error('Fixture loses append acknowledgement');
  }
  const appendSpy = vi.spyOn(setup.nats.store, 'append');
  appendSpy.mockImplementationOnce(lose);
  const closed = socketClose(peer);
  peer.send(JSON.stringify(report()));
  assert.equal((await closed)[0], 1011);
  await link.settled();
  assert.deepEqual(privateFrames(client.frames), []);
  const rows = await history(setup.nats.store, firstStream, 'test');
  assert.equal(rows.at(-1)?.event.type, SharedEvent.OutputLost);
  const stringifyCheck = expect(JSON.stringify(rows));
  stringifyCheck.not.toContain(canary);
}
it('clears an uncertain append without releasing or remembering reply bytes', losesAppendReply);

/** Collect the requests to remove private replies from a browser. */
function clearanceFrames(frames: ServerMessage[])
{

  /** Identify a request to clear the original private reply. */
  function clearance(frame: ServerMessage)
  {
    return frame.type === privateCleared;
  }
  return frames.filter(clearance);
}

/** Pin the exact conversation, turn and input whose private text must disappear. */
function expectedClearance()
{
  return { version: 1, topic: chatRead, type: privateCleared,
    conversationId: firstChat, turnId: firstChat, threadId: firstChat, generation: 1,
    inputGeneration: 'input' };
}

/** Wait for private delivery before saving completion of this turn. */
async function completedReply()
{
  const client = await subscribe();
  await send();

  /** Require the original browser to receive exactly one reply. */
  function delivered()
  {
    assert.equal(privateFrames(client.frames).length, 1);
  }
  await vi.waitFor(delivered);
  const completed = { conversationId: firstChat, turnId: firstChat };
  await setup.append(firstStream, SharedEvent.TurnCompleted, completed);
  return client;
}

/** Change the Memory source or grant used by the earlier private response. */
async function changeFact(kind: string, memoryId: string = factId)
{
  const subject = `scope-${scopeId}`;
  if (kind === expiredSession) {
    const expired = Date.now() + 120_000;
    const clock = vi.spyOn(Date, 'now');
    clock.mockReturnValue(expired);
  } else if (kind === revoked) {
    const resourceType = memoryRead;
    const subject = grantStream(resourceType, scopeId);
    const data = { resourceType, resourceId: scopeId, granteeKind: AccessRole.Member,
      granteeId: ActorId.Alice, revokedBy: ActorId.Alice };
    const saved = await setup.append(subject, 'grant.revoked', data);
    await setup.auth.handler.handle(saved, setup.db);
  } else if (kind === corrected) {
    const rows = await history(setup.nats.store, subject, 'test');
    const original = memoryWrittenDataSchema.parse(rows[0]?.event.data);
    const data = { ...original, memoryId, revision: 2, expectedRevision: 1,
      supersedes: { memoryId, revision: 1 }, reason: MessageField.Human };
    await setup.append(subject, 'memory.corrected', data);
  } else {
    const data = { schemaVersion: 1, scopeId, scopeKind: memberScopeExample, ownerId: ActorId.Alice,
      memoryId, revision: 2, expectedRevision: 1 };
    await setup.append(subject, 'memory.forgotten', data);
  }
}

/** Wait for a round trip so previous frames can arrive before assertions. */
async function flushBrowser(client: WebSocket)
{

  /** Listen before pinging so an immediate browser response is observed. */
  async function receivePong()
  {
    await once(client, 'pong');
  }
  const pong = receivePong();
  client.ping();
  await pong;
}
async function clearsOriginalBrowser(kind: string)
{
  const first = await completedReply();
  const sameChat = await subscribe();
  const second = await subscribe('second');
  const bob = await subscribe(ActorId.Bob, ActorId.Bob);
  await changeFact(kind);
  await link.memory.poll(firstChat);
  await flushBrowser(first.socket);
  assert.deepEqual(clearanceFrames(first.frames), [expectedClearance()]);
  assert.deepEqual(clearanceFrames(sameChat.frames), []);
  assert.deepEqual(clearanceFrames(second.frames), []);
  assert.deepEqual(clearanceFrames(bob.frames), []);
  await link.memory.poll(firstChat);
  await flushBrowser(first.socket);
  assert.equal(clearanceFrames(first.frames).length, 1);
  assert.equal(first.socket.readyState, WebSocket.OPEN);
}
it.each([corrected, forgotten, expiredSession, revoked])(
  'clears only the original live browser after completed memory %s', clearsOriginalBrowser);

/** Acknowledge a completed report after a stop and check the saved history. */
async function completeStoppedTurn()
{
  const completed = { type: SharedEvent.TurnCompleted, conversationId: firstChat, turnId: firstChat,
    assistantId: 'assistant', sequence: 2, previousSequence: 1 };
  const response = nextReceipt();
  peer.send(JSON.stringify(completed));
  const receipt = await response;
  assert.deepEqual(receipt, { type: SessionFrame.Ack, sequence: 2 });
  await link.settled();
  const rows = await history(setup.nats.store, firstStream, 'test');
  assert.equal(rows.at(-1)?.event.type, SharedEvent.TurnCompleted);
}
async function clearsDeliveredReplyOnStop(completionBeforePoll: boolean)
{
  const first = await subscribe();
  await send();
  await flushBrowser(first.socket);
  assert.equal(privateFrames(first.frames).length, 1);
  const laterSubscriber = await subscribe();
  const neighbourStop = { conversationId: firstChat, turnId: 'neighbour', requestedBy: ActorId.Alice };
  await setup.append(firstStream, stopRequested, neighbourStop);
  await link.memory.poll(firstChat);
  await flushBrowser(first.socket);
  assert.deepEqual(clearanceFrames(first.frames), []);
  const stop = { conversationId: firstChat, turnId: firstChat, requestedBy: ActorId.Alice };
  await setup.append(firstStream, stopRequested, stop);
  if (completionBeforePoll)
    await completeStoppedTurn();
  await link.memory.poll(firstChat);
  await flushBrowser(first.socket);
  assert.deepEqual(clearanceFrames(first.frames), [expectedClearance()]);
  if (!completionBeforePoll)
    await completeStoppedTurn();
  await link.memory.poll(firstChat);
  await link.memory.poll(firstChat);
  await flushBrowser(first.socket);
  await flushBrowser(laterSubscriber.socket);
  assert.deepEqual(clearanceFrames(first.frames), [expectedClearance()]);
  assert.equal(privateFrames(first.frames).length, 1);
  assert.deepEqual(clearanceFrames(laterSubscriber.frames), []);
  assert.deepEqual(privateFrames(laterSubscriber.frames), []);
  assert.equal(first.socket.readyState, WebSocket.OPEN);
}
it.each([false, true])(
  'clears a delivered reply once after saved Stop with completion before poll: %s',
  clearsDeliveredReplyOnStop);

async function prematureReceiptCannotForgetBrowser()
{
  const first = await completedReply();
  const receipt = { type: privateCleared, conversationId: firstChat,
    turnId: firstChat, threadId: firstChat };
  link.memory.receive(receipt);
  await changeFact(forgotten);
  await link.memory.poll(firstChat);
  await flushBrowser(first.socket);
  assert.deepEqual(clearanceFrames(first.frames), [expectedClearance()]);
  link.memory.receive(receipt);
  await link.memory.poll(firstChat);
  await flushBrowser(first.socket);
  assert.equal(clearanceFrames(first.frames).length, 1);
}
it('cannot use an unsolicited computer receipt to drop browser clearance',
  prematureReceiptCannotForgetBrowser);

async function clearsBridgeReplies()
{
  const first = await completedReply();
  const second = await subscribe('second');
  const secondReport = { ...report(), conversationId: 'second', turnId: 'second',
    threadId: 'second', sequence: 2 };
  await send(secondReport);
  const closed = socketClose(link.socket);
  link.socket.terminate();
  await closed;
  await flushBrowser(first.socket);
  await flushBrowser(second.socket);
  assert.deepEqual(clearanceFrames(first.frames), [expectedClearance()]);
  const expected = { ...expectedClearance(), conversationId: 'second',
    turnId: 'second', threadId: 'second' };
  assert.deepEqual(clearanceFrames(second.frames), [expected]);
}
it('clears every delivered reply bound to a lost bridge', clearsBridgeReplies);

async function closesOrReplaces(kind: string)
{
  const first = await completedReply();
  if (kind === chatClosed) {
    const data = { conversationId: firstChat, closedBy: ActorId.Alice };
    await setup.append(firstStream, 'conversation.closed', data);
  } else {
    const data = { assistantId: 'assistant', computerId: 'computer', generation: 2,
      podUid: 'replacement' };
    await setup.append('computer-assistant', SharedEvent.ComputerReady, data);
  }
  await link.memory.poll(firstChat);
  await flushBrowser(first.socket);
  assert.deepEqual(clearanceFrames(first.frames), [expectedClearance()]);
}
it.each([chatClosed, 'replacement'])('clears delivered output when %s', closesOrReplaces);

async function disconnectedBrowserCannotRedirect()
{
  const first = await completedReply();
  const closed = socketClose(first.socket);
  first.socket.terminate();
  await closed;
  const replacement = await subscribe();
  await changeFact(forgotten);
  await link.memory.poll(firstChat);
  await flushBrowser(replacement.socket);
  assert.deepEqual(clearanceFrames(replacement.frames), []);
}
it('drops disconnected browser tracking without notifying a new subscription',
  disconnectedBrowserCannotRedirect);

async function unrelatedActivityKeepsReply()
{
  const first = await completedReply();
  await changeFact(forgotten, unrelated);
  const message = { conversationId: firstChat, authorId: ActorId.Alice, authorKind: MessageField.Human,
    contentType: MessageField.Text, ...({ utterance: 'Another question' }) };
  await setup.append(firstStream, SharedEvent.MessagePosted, message);
  const upload = { conversationId: firstChat, fileId: 'upload', uploadedBy: ActorId.Alice,
    name: 'fixture.txt', mime: 'text/plain', size: 1, sha256: 'a'.repeat(64),
    objectKey: 'fixture' };
  await setup.append(firstStream, 'file.uploaded', upload);
  const neighbour = { conversationId: firstChat, turnId: 'neighbour' };
  await setup.append(firstStream, SharedEvent.TurnCompleted, neighbour);
  await link.memory.poll(firstChat);
  await flushBrowser(first.socket);
  assert.deepEqual(clearanceFrames(first.frames), []);
  assert.equal(first.socket.readyState, WebSocket.OPEN);
  await changeFact(forgotten);
  await link.memory.poll(firstChat);
  await flushBrowser(first.socket);
  assert.deepEqual(clearanceFrames(first.frames), [expectedClearance()]);
}
it('keeps the reply and viewer open through unrelated facts, messages, uploads and turns',
  unrelatedActivityKeepsReply);

async function oldReceiptKeepsLaterReply(change: Partial<ReturnType<typeof report>>)
{
  const first = await completedReply();
  const stale = { type: privateCleared, conversationId: firstChat,
    turnId: firstChat, threadId: firstChat, ...change };
  link.memory.receive(stale);
  await changeFact(forgotten);
  await link.memory.poll(firstChat);
  await flushBrowser(first.socket);
  assert.deepEqual(clearanceFrames(first.frames), [expectedClearance()]);
}
const staleThread = { threadId: 'old' };
const staleGeneration = { generation: 2 };
const staleInput = { inputGeneration: 'old' };
const staleTurn = { turnId: 'old' };
const otherConversation = { conversationId: 'second' };
const staleReceipts = [staleThread, staleGeneration, staleInput, staleTurn, otherConversation];
it.each(staleReceipts)(
  'cannot redirect or consume clearance with a stale receipt %j', oldReceiptKeepsLaterReply);

async function oldInvalidationKeepsNextReply()
{
  const first = await completedReply();
  const rows = await history(setup.nats.store, firstStream, 'test');
  const preparation = rows.find(isPreparation);
  if (!preparation)
    throw new Error('Missing fixture preparation');
  const original = memoryContextRecordedEventSchema.parse(preparation.event).data;
  const next = { ...original, turnId: 'next', threadId: 'next-thread', inputGeneration: 'next-input' };
  const message = { conversationId: firstChat, authorId: ActorId.Alice, authorKind: MessageField.Human,
    contentType: MessageField.Text, ...({ utterance: 'Next question' }) };
  const request = envelope('test', firstStream, SharedEvent.MessagePosted, message);
  const requests = [{ ...request, id: 'next', commandId: 'next' }];
  await setup.nats.seed(requests);
  const started = { conversationId: firstChat, turnId: 'next', threadId: 'next-thread',
    requesterId: ActorId.Alice, assistantId: 'assistant', computerId: 'computer',
    task: 'chat_turn' as const, executionMode: Execution.Restricted, payingGroupId: AccessCase.Sales };
  await setup.append('computer-assistant', SharedEvent.ComputerStarted, started);
  const observed = { ...started, type: SharedEvent.TurnStarted, sequence: 2 };
  link.memory.observe(observed);
  await link.memory.accept(observed, started);
  await contextRecord(firstChat, next);
  const loaded = { ...next, action: loadedContext, delivery: 'initial' };
  await contextRecord(firstChat, loaded);
  const reply = { ...report(), sequence: 2, previousSequence: 1, turnId: 'next', threadId: 'next-thread',
    inputGeneration: 'next-input' };
  await send(reply);
  await flushBrowser(first.socket);
  assert.equal(privateFrames(first.frames).length, 2);
  await changeFact(forgotten);
  await link.memory.poll(firstChat);
  await flushBrowser(first.socket);
  assert.deepEqual(clearanceFrames(first.frames), [expectedClearance()]);
  const receipt = { type: privateCleared, conversationId: firstChat,
    turnId: firstChat, threadId: firstChat };
  link.memory.receive(receipt);
  const closed = socketClose(link.socket);
  link.socket.terminate();
  await closed;
  await flushBrowser(first.socket);
  const expected = { ...expectedClearance(), turnId: 'next', threadId: 'next-thread',
    inputGeneration: 'next-input' };
  assert.deepEqual(clearanceFrames(first.frames), [expectedClearance(), expected]);
}

/** Identify the saved Memory context for the turn under test. */
function isPreparation(row: Awaited<ReturnType<typeof history>>[number])
{
  return row.event.type === memoryContextSaved;
}
it('keeps old turn, thread and input identities separate from the next delivered reply',
  oldInvalidationKeepsNextReply);

async function signOutEndsPrivateDelivery()
{
  const first = await subscribe();
  const sameSession = await subscribe('second', ActorId.Alice, first.headers.cookie);
  const otherSession = await subscribe('second');
  const otherMember = await subscribe(ActorId.Bob, ActorId.Bob);
  let closeCode: number | undefined;

  /** Remember the close code returned on sign-out. */
  function closed(code: number)
  {
    closeCode = code;
  }
  first.socket.once('close', closed);
  const logout = { method: HttpMethod.Write, url: '/auth/logout', headers: first.headers };
  const result = await app.inject(logout);
  assert.equal(result.statusCode, 200);

  /** Confirm the original session and its other chat were both disconnected. */
  function signedOut()
  {
    assert.equal(closeCode, 1008);
    assert.equal(sameSession.socket.readyState, WebSocket.CLOSED);
  }
  await vi.waitFor(signedOut);
  await send();
  assert.deepEqual(privateFrames(first.frames), []);
  assert.deepEqual(privateFrames(sameSession.frames), []);
  await flushBrowser(otherSession.socket);
  await flushBrowser(otherMember.socket);
  assert.equal(otherSession.socket.readyState, WebSocket.OPEN);
  assert.equal(otherMember.socket.readyState, WebSocket.OPEN);
  assert.deepEqual(privateFrames(otherSession.frames), []);
  assert.deepEqual(privateFrames(otherMember.frames), []);
}
it('ends private delivery on every socket for the signed-out cookie only',
  signOutEndsPrivateDelivery);
