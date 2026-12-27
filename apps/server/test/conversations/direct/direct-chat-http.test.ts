/** @file Exercise direct messages and subscriptions before and after access changes. */

import assert from 'node:assert/strict';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { generateKeyPairSync } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { once } from 'node:events';
import { writeFile } from 'node:fs/promises';
import { WebSocket } from 'ws';
import { expect, it } from 'vitest';

import { tokenIssuer } from '@opencrane/auth/tokens';
import { until } from '@opencrane/authz/testing';
import { rebuildMembers } from '@opencrane/authz/rebuild';
import { deleteStoreById } from '@opencrane/authz/client';
import { wireSubject } from '@opencrane/event-store/contract';
import { conversations } from '@opencrane/projections/conversations';
import { envelope } from '@opencrane/event-store/model-event';
import { history } from '@opencrane/event-store/event-history';
import { messageObjectSchema } from '@opencrane/protocol-json';
import { chatMessageSchema, chatFeedSchema } from '@opencrane/protocol-chat-feed';
import { chatListSchema } from '@opencrane/protocol-chat-directory';
import { chatColleaguesSchema } from '@opencrane/protocol-chat-participants';
import { chatChangeSchema } from '@opencrane/protocol-chat-changes';

import { SandboxClient } from '../../../src/computers/sandbox.ts';
import { watchBridges } from '../../../src/chat/bridge.ts';
import { attachWebSocketServer } from '../../../src/realtime/websocket.ts';
import { directFixture } from '../../support/conversations/sessions/direct-fixture.ts';
import { socketInbox } from '../../support/sockets/socket-inbox.ts';
import { socketClose } from '../../support/sockets/socket-close.ts';
import {
  ActorId, HttpMethod, SessionFrame, SessionContext, SharedEvent, WorkStatus,
  MessageField, SigningFormat,
} from '../examples.ts';
import {
  memberCarol, conversationTopic, memberRemoved, withoutComputer, missingChange,
  httpTransport, socketTransport, concurrentMessage, secondSubject, serviceTimeoutMs,
  removalWindowMs, eventType, savedCommand,
} from './examples.ts';
import { ChatAccess, StartWire, ChatEvent } from '../children/wire-examples.ts';

/** Release the WebSocket listener before closing its HTTP server. */
async function closeServer(server: ReturnType<typeof attachWebSocketServer>)
{
  const closed = Promise.withResolvers<void>();
  /** Release the waiting test after both socket endpoints have shut down. */
  function onClosed()
  {
    closed.resolve();
  }
  server.close(onClosed);
  await closed.promise;
}

/** Read messages from both participants before and after rebuilding the feed. */
async function exchangeDirectMessages()
{
  const fixture = await directFixture();
  const { app, headers, runner } = fixture;
  try {
    const input = await fixture.create();
    const retried = await app.inject({
      method: 'POST', url: '/api/conversations', headers: headers(), payload: input,
    });
    assert.equal(retried.statusCode, 200);
    for (const memberId of [ActorId.Alice, ActorId.Bob]) {
      const response = await app.inject({
        method: 'POST', url: '/api/conversations/direct/messages', headers: headers(memberId),
        payload: { id: `send-${memberId}`, text: `Hello from ${memberId} @agent` },
      });
      assert.equal(response.statusCode, 200);
    }
    await runner.run(conversations);
    for (const memberId of [ActorId.Alice, ActorId.Bob]) {
      const response = await app.inject({
        url: '/api/conversations/direct/messages', headers: headers(memberId),
      });
      assert.equal(response.statusCode, 200);
      const feed = chatFeedSchema.parse(response.json());
      assert.equal(feed.rows.length, 3);
      assert.equal(feed.rows[2]?.data.text, 'Hello from bob @agent');
      const list = await app.inject({ url: '/api/conversations', headers: headers(memberId) });
      const parsed = chatListSchema.parse(list.json());
      const responseCheck = expect(parsed.rows[0]);
      responseCheck.toMatchObject({ mode: StartWire.Direct, participantIds: [ActorId.Alice, ActorId.Bob] });
    }
    const denied = await app.inject({
      url: '/api/conversations/direct/messages', headers: headers(memberCarol),
    });
    const guessed = await app.inject({
      url: '/api/conversations/guessed/messages', headers: headers(memberCarol),
    });
    assert.equal(denied.statusCode, 403);
    assert.equal(guessed.statusCode, 403);
    assert.equal(guessed.body, denied.body);
    const rebuilt = await rebuildMembers(fixture.fga.apiUrl, 'test', fixture.nats.reader, {
      verifyAgainst: fixture.options.binding,
    });
    assert.equal((await rebuilt.conversation(ActorId.Bob, StartWire.Direct, 'post')).allowed, true);
    assert.equal((await rebuilt.conversation(memberCarol, StartWire.Direct, 'read')).allowed, false);
    await deleteStoreById(fixture.fga.apiUrl, rebuilt.binding.storeId);
    await runner.rebuild(conversations);
    const reloaded = await app.inject({
      url: '/api/conversations/direct/messages', headers: headers(ActorId.Bob),
    });
    assert.equal(chatFeedSchema.parse(reloaded.json()).rows[2]?.data.text, 'Hello from bob @agent');
  } finally {
    await fixture.close();
  }

}
it('lets both participants exchange and reload direct messages while keeping owners outside',
  exchangeDirectMessages, serviceTimeoutMs);

/** Resume from the last delivered message and stop when a participant loses access. */
async function reconnectAfterRemoval()
{
  const fixture = await directFixture();
  const inbox = socketInbox(chatMessageSchema);
  const received = inbox.frames;
  let socket: WebSocket | undefined;
  let wss: ReturnType<typeof attachWebSocketServer> | undefined;
  try {
    await fixture.create();
    const address = await fixture.app.listen({ host: '127.0.0.1', port: 0 });
    const realtime = {
      feed: fixture.feed, binding: fixture.options.binding, chat: fixture.options,
    };
    wss = attachWebSocketServer(fixture.app.server, fixture.app.log, fixture.config, realtime);

    /** Subscribe as a participant from a saved position and generation. */
    async function connect(since: number, generation?: number)
    {
      const connectionOptions = { headers: fixture.headers(ActorId.Bob) };
      const connection = new WebSocket(`${address.replace('http:', 'ws:')}/ws`, connectionOptions);
      connection.on('message', inbox.receive);
      await once(connection, 'open');
      const subscription = {
        type: SessionFrame.Subscribe, topic: conversationTopic, conversationId: StartWire.Direct,
          since, generation,
      };
      connection.send(JSON.stringify(subscription));
      return connection;
    }

    /** Wait for confirmation before reconnecting or removing access. */
    function isReady()
    {
      return received.some(isReadyMessage);
    }
    socket = await connect(0);
    await until(isReady);
    const cursor = received.at(-1);
    assert.ok(cursor);
    socket.terminate();
    await socketClose(socket);
    received.length = 0;
    await fixture.app.inject({
      method: 'POST', url: '/api/conversations/direct/messages', headers: fixture.headers(),
      payload: { id: 'offline', text: 'While you were offline' },
    });
    await fixture.runner.run(conversations);
    socket = await connect(cursor.position, cursor.generation);
    await until(isReady);
    const delivered = received.filter(isEventMessage);
    const mapCheck = expect(delivered.map(messageId));
    mapCheck.toEqual(['offline']);
    const closed = socketClose(socket);
    const started = performance.now();
    await fixture.append('member-bob', memberRemoved, {
      memberId: ActorId.Bob, removedBy: memberCarol,
    }, false);
    await Promise.race([closed, removalDeadline()]);
    assert.ok(performance.now() - started < removalWindowMs);
    assert.equal(socket.readyState, WebSocket.CLOSED);
    assert.equal(received.some(isRefusedMessage), true);
    const response = await fixture.app.inject({
      url: '/api/conversations/direct/messages', headers: fixture.headers(ActorId.Bob),
    });
    assert.equal(response.statusCode, 403);
    const bodyCheck = expect(response.body);
    bodyCheck.not.toContain('offline');
  } finally {
    socket?.terminate();
    if (wss) {
      await closeServer(wss);
    }
    await fixture.close();
  }

}
it('reconnects in position order and revokes a socket within two seconds before IAM catches up',
  reconnectAfterRemoval, serviceTimeoutMs);

/** Recognise the saved position at the end of a subscription. */
function isReadyMessage(message: ReturnType<typeof chatMessageSchema.parse>)
{
  return message.type === SessionFrame.Ready;
}

/** Keep only the events sent since the requested position. */
function isEventMessage(message: ReturnType<typeof chatMessageSchema.parse>)
{
  return message.type === SessionFrame.Event;
}

/** Identify each delivered message by its saved event id. */
function messageId(message: ReturnType<typeof chatMessageSchema.parse>)
{
  return message.row?.id;
}

/** Read the mode even before a newly saved chat has a content projection. */
async function readsModeBeforeContentProjection()
{
  const fixture = await directFixture();
  try {
    const input = { id: 'create', conversationId: StartWire.Direct, mode: StartWire.Direct,
      colleagueId: ActorId.Bob };
    const creationRequest = {
      method: HttpMethod.Write, url: '/api/conversations', headers: fixture.headers(), payload: input,
    };
    const created = await fixture.app.inject(creationRequest);
    assert.equal(created.statusCode, 200);
    const rows = await history(fixture.nats.store, 'conversation-direct', 'test');
    assert.ok(rows[0]);
    await fixture.auth.handler.handle(rows[0].event, fixture.db);
    const historyRequest = {
      url: '/api/conversations/direct/messages', headers: fixture.headers(),
    };
    const response = await fixture.app.inject(historyRequest);
    assert.equal(response.statusCode, 200);
    const parseCheck = expect(chatFeedSchema.parse(response.json()));
    parseCheck.toMatchObject({
      rows: [], computerState: withoutComputer,
    });
  } finally {
    await fixture.close();
  }
}

it('reads recorded direct mode before its content projection catches up',
  readsModeBeforeContentProjection, serviceTimeoutMs);

/** Fail if a removed participant can keep a socket longer than two seconds. */
async function removalDeadline()
{
  await delay(removalWindowMs);
  throw new Error('Removal did not close the socket within two seconds');
}

/** Check that retries recover the original chat and message without saving either twice. */
async function checkOriginalChatCommands()
{
  const fixture = await directFixture();
  try {
    const candidates = await fixture.app.inject({
      url: '/api/chat/colleagues?limit=1', headers: fixture.headers(),
    });
    assert.equal(candidates.statusCode, 200);
    const parseCheck = expect(chatColleaguesSchema.parse(candidates.json()));
    parseCheck.toEqual({
      rows: [{ memberId: ActorId.Bob, displayName: ActorId.Bob }], next: ActorId.Bob,
    });
    await fixture.create();
    const creation = await fixture.app.inject({
      url: '/api/conversations/direct/changes/create', headers: fixture.headers(),
    });
    assert.equal(creation.statusCode, 200);
    const parseCheckAgain = expect(chatChangeSchema.parse(creation.json()));
    parseCheckAgain.toMatchObject({
      status: WorkStatus.Appended, conversationId: StartWire.Direct, commandId: 'create',
        type: SharedEvent.ConversationCreated,
      projection: { content: 'current', iam: 'current' },
    });
    await fixture.app.inject({
      method: 'POST', url: '/api/conversations/direct/messages', headers: fixture.headers(),
      payload: { id: 'sent', text: 'One message' },
    });
    const head = await fixture.nats.store.head();
    const applying = await fixture.app.inject({
      url: '/api/conversations/direct/changes/sent', headers: fixture.headers(ActorId.Bob),
    });
    assert.equal(applying.statusCode, 404);
    await fixture.runner.run(conversations);
    const send = await fixture.app.inject({
      url: '/api/conversations/direct/changes/sent', headers: fixture.headers(ActorId.Bob),
    });
    assert.equal(send.statusCode, 200);
    const sendCheck = expect(chatChangeSchema.parse(send.json()));
    sendCheck.toMatchObject({
      status: WorkStatus.Appended, commandId: 'sent', type: SharedEvent.MessagePosted,
      projection: { content: 'current', iam: 'current' },
    });
    assert.equal(await fixture.nats.store.head(), head);
    const absent = await fixture.app.inject({
      url: '/api/conversations/direct/changes/unknown', headers: fixture.headers(),
    });
    assert.equal(absent.statusCode, 404);
    const jsonCheck = expect(messageObjectSchema.parse(absent.json()));
    jsonCheck.toEqual({ status: missingChange });
  } finally {
    await fixture.close();
  }

}
it('supplies active colleagues and reconciles the original creation and send without posting again',
  checkOriginalChatCommands, serviceTimeoutMs);

/** Reject unsupported audiences and changed commands without widening access. */
async function rejectAlteredChat()
{
  const fixture = await directFixture();
  try {
    const input = await fixture.create();
    const invalidBodies = [
      { ...input, id: 'assistant', assistantId: 'assistant' },
      { ...input, id: 'third', participantIds: [ActorId.Alice, ActorId.Bob, memberCarol] },
      { ...input, id: 'self', colleagueId: ActorId.Alice },
      { ...input, id: 'spoof', createdBy: memberCarol, silo: 'other' },
    ];
    for (const payload of invalidBodies) {
      const response = await fixture.app.inject({
        method: 'POST', url: '/api/conversations', headers: fixture.headers(), payload,
      });
      assert.equal(response.statusCode, 400);
    }
    const changed = await fixture.app.inject({
      method: 'POST', url: '/api/conversations', headers: fixture.headers(),
      payload: { ...input, colleagueId: memberCarol },
    });
    assert.equal(changed.statusCode, 409);
    const invalidMessages = [
      { id: 'mode-edit', mode: SessionContext.Agent, assistantId: 'assistant' },
      { id: 'stop', stopTurnId: 'message' },
      { id: 'participant', participantId: memberCarol },
    ];
    for (const payload of invalidMessages) {
      const response = await fixture.app.inject({
        method: 'POST', url: '/api/conversations/direct/messages', headers: fixture.headers(), payload,
      });
      const responseCheck = expect([400, 409]);
      responseCheck.toContain(response.statusCode);
    }
    const outsider = await fixture.app.inject({
      method: 'POST', url: '/api/conversations/direct/messages', headers: fixture.headers(memberCarol),
      payload: { id: 'outsider', text: 'Not a participant' },
    });
    assert.equal(outsider.statusCode, 403);
    const closedData = { conversationId: StartWire.Direct, closedBy: ActorId.Alice };
    await fixture.append('participation-direct', ChatEvent.Closed, closedData, false);
    const closed = await fixture.app.inject({
      method: 'POST', url: '/api/conversations/direct/messages', headers: fixture.headers(),
      payload: { id: 'after-close', text: 'Must refuse' },
    });
    assert.equal(closed.statusCode, 409);
    await fixture.append('member-bob', memberRemoved, { memberId: ActorId.Bob,
      removedBy: memberCarol }, false);
    const originalRequest = {
      method: HttpMethod.Write, url: '/api/conversations',
      headers: fixture.headers(), payload: input,
    };
    const original = await fixture.app.inject(originalRequest);
    assert.equal(original.statusCode, 200);
    const originalRows = await history(fixture.nats.store, 'conversation-direct', 'test');
    assert.ok(originalRows[0]);
    const jsonCheck = expect(savedCommand.parse(original.json()));
    jsonCheck.toEqual({ status: WorkStatus.Appended, sequence: originalRows[0].sequence });
    const removed = await fixture.app.inject({
      method: 'POST', url: '/api/conversations', headers: fixture.headers(),
      payload: { ...input, id: 'new', conversationId: 'new' },
    });
    assert.equal(removed.statusCode, 403);
    const candidates = await fixture.app.inject({
      url: '/api/chat/colleagues', headers: fixture.headers(),
    });
    const parseCheck = expect(chatColleaguesSchema.parse(candidates.json()));
    parseCheck.toEqual({ rows: [{ memberId: memberCarol, displayName: memberCarol }], next: null });
    const rows = await history(fixture.nats.store, 'conversation-direct', 'test');
    const mapCheck = expect(rows.map(eventType));
    mapCheck.toEqual([SharedEvent.ConversationCreated, ChatEvent.Closed]);
  } finally {
    await fixture.close();
  }

}
it('refuses invalid audiences, altered commands, mode edits, closed sends and stale membership',
  rejectAlteredChat, serviceTimeoutMs);

/** Read authoritative messages one page at a time and refuse reads during an IAM outage. */
async function pageSavedMessages()
{
  const fixture = await directFixture();
  let paused = false;
  try {
    await fixture.create();
    await seedPagingMessages(fixture);
    await fixture.runner.run(conversations);
    const first = await fixture.app.inject({
      url: '/api/conversations/direct/messages', headers: fixture.headers(ActorId.Bob),
    });
    assert.equal(first.statusCode, 200);
    const page = chatFeedSchema.parse(first.json());
    assert.equal(page.rows.length, 100);
    const last = page.rows.at(-1);
    assert.ok(last);
    const cursor = last.position;
    const second = await fixture.app.inject({
      url: `/api/conversations/direct/messages?since=${cursor}`, headers: fixture.headers(ActorId.Bob),
    });
    assert.equal(second.statusCode, 200);
    const remaining = chatFeedSchema.parse(second.json());
    const mapCheck = expect(remaining.rows.map(rowId));
    mapCheck.toEqual(['page-99', 'page-100']);
    await fixture.fga.pause();
    paused = true;
    const refused = await fixture.app.inject({
      url: '/api/conversations/direct/messages', headers: fixture.headers(),
    });
    assert.equal(refused.statusCode, 503);
    const bodyCheck = expect(refused.body);
    bodyCheck.not.toContain('Message');
  } finally {
    // Do not hide an earlier assertion failure by trying to resume a running fixture.
    try {
      if (paused)
        await fixture.fga.resume();
    } finally {
      await fixture.close();
    }
  }

}
it('pages authoritative history and fails closed when IAM is unavailable',
  pageSavedMessages, serviceTimeoutMs);

/** Append enough real messages to need a second page of history. */
async function seedPagingMessages(fixture: Awaited<ReturnType<typeof directFixture>>)
{
  const previousHead = await fixture.nats.store.head();
  // Paging tests content reads; command admission and retries have separate coverage.
  for (let index = 0; index < 101; index++) {
    const encrypted = ({ utterance: `Message ${index}` });
    const data = {
      conversationId: StartWire.Direct, authorId: ActorId.Alice, authorKind: MessageField.Human,
      contentType: MessageField.Text, ...encrypted,
    };
    const event = envelope('test', 'conversation-direct', SharedEvent.MessagePosted, data, `page-${index}`);
    event.principal = { kind: MessageField.Human, id: ActorId.Alice };
    await fixture.nats.connection.request(wireSubject(event.subject), JSON.stringify(event));
  }
  assert.equal(await fixture.nats.store.head(), previousHead + 101);
}

/** Compare messages across pages using their original ids. */
function rowId(row: ReturnType<typeof chatFeedSchema.parse>['rows'][number])
{
  return row.id;
}

const ordinaryModes = [StartWire.Direct, ChatAccess.Group] as const;

/** Keep ordinary human messages out of model, Computer and approval workflows. */
async function withoutAssistant(mode: typeof ordinaryModes[number])
{
  const fixture = await directFixture();
  let requests = 0;

  /** Count any accidental connection to the upstream Computer service. */
  function recordRequest(request: IncomingMessage, response: ServerResponse)
  {
    requests++;
    request.resume();
    response.writeHead(500);
    response.end();
  }
  const upstream = createServer(recordRequest);
  const stop = new AbortController();
  let work: Promise<void> | undefined;
  try {
    await fixture.create(mode);
    await fixture.app.inject({
      method: 'POST', url: '/api/conversations/direct/messages', headers: fixture.headers(),
      payload: { id: MessageField.Human, text: 'Ordinary text @agent' },
    });
    await fixture.runner.run(conversations);
    const head = await fixture.nats.store.head();
    const keyOptions = { namedCurve: 'P-256' };
    const keyPair = generateKeyPairSync('ec', keyOptions);
    const privateKey = keyPair.privateKey.export({ type: SigningFormat.Private, format: 'pem' });
    const privateKeyPath = `${fixture.directory}/issuer.pem`;
    await writeFile(privateKeyPath, privateKey);
    const tokens = await tokenIssuer({ privateKeyPath, issuer: 'https://direct.test/' });
    upstream.listen(0, '127.0.0.1');
    await once(upstream, 'listening');
    const address = upstream.address();
    if (!address || typeof address === 'string')
      throw new Error('Missing upstream port');
    const kube = new SandboxClient('/unused-direct-kubeconfig', 'test');
    work = watchBridges(fixture.options, tokens, kube, `http://127.0.0.1:${address.port}`, stop.signal);
    await delay(800);
    stop.abort();
    await work;
    assert.equal(requests, 0);
    assert.equal(await fixture.nats.store.head(), head);
    const rows = await history(fixture.nats.store, 'conversation-direct', 'test');
    const mapCheck = expect(rows.map(eventType));
    mapCheck.toEqual([SharedEvent.ConversationCreated, SharedEvent.MessagePosted]);
  } finally {
    stop.abort();
    await work;
    upstream.close();
    await fixture.close();
  }
}
it.each(ordinaryModes)(
  'keeps %s messages out of the bridge, computer, approval and budget paths',
  withoutAssistant, serviceTimeoutMs);

const transports = [httpTransport, socketTransport] as const;
it.each(transports)(
  'keeps %s authorised when the other participant posts during a history drain', sendDuringRead,
    serviceTimeoutMs,
);

/** Check that a concurrent post does not interrupt a permitted history read. */
async function sendDuringRead(transport: typeof transports[number])
{
  const fixture = await directFixture();
  const gate = Promise.withResolvers<void>();
  const started = Promise.withResolvers<void>();
  const inbox = socketInbox(chatMessageSchema);
  const received = inbox.frames;
  let socket: WebSocket | undefined;
  let wss: ReturnType<typeof attachWebSocketServer> | undefined;
  try {
    await fixture.create();
    const originalDb = fixture.options.db;
    let paused = false;

    /** Hold the first history reply until the other participant posts. */
    async function pauseHistory<
      Row extends Awaited<ReturnType<typeof originalDb.query>>['rows'][number],
      Arguments extends Parameters<typeof originalDb.query>,
    >(...args: Arguments)
    {
      const [sql] = args;
      const result = await originalDb.query<Row>(args[0], args[1]);
      if (!paused && sql.startsWith('SELECT * FROM conversation_feed')) {
        paused = true;
        started.resolve();
        await gate.promise;
      }
      return result;
    }
    fixture.options.db = { query: pauseHistory };
    let reading: Promise<{ statusCode: number }> | undefined;
    if (transport === httpTransport) {
      reading = fixture.app.inject({
        url: '/api/conversations/direct/messages', headers: fixture.headers(),
      });
    } else {
      const address = await fixture.app.listen({ host: '127.0.0.1', port: 0 });
      const realtime = {
        feed: fixture.feed, binding: fixture.options.binding, chat: fixture.options,
      };
      wss = attachWebSocketServer(fixture.app.server, fixture.app.log, fixture.config, realtime);
      const connectionOptions = { headers: fixture.headers() };
      socket = new WebSocket(`${address.replace('http:', 'ws:')}/ws`, connectionOptions);
      socket.on('message', inbox.receive);
      await once(socket, 'open');
      const subscription = {
        type: SessionFrame.Subscribe, topic: conversationTopic, conversationId: StartWire.Direct, since: 0,
      };
      socket.send(JSON.stringify(subscription));
    }
    await started.promise;
    const sent = await fixture.app.inject({
      method: 'POST', url: '/api/conversations/direct/messages', headers: fixture.headers(ActorId.Bob),
      payload: { id: concurrentMessage, text: 'During the read' },
    });
    assert.equal(sent.statusCode, 200);
    gate.resolve();
    if (reading) {
      assert.equal((await reading).statusCode, 200);
    } else {
      await fixture.runner.run(conversations);

      /** Wait for the concurrent post to arrive over the subscription. */
      function delivered()
      {
        return received.some(isConcurrentMessage);
      }
      await until(delivered);
      assert.equal(socket?.readyState, WebSocket.OPEN);
      assert.equal(received.some(isRefusedMessage), false);
    }
  } finally {
    gate.resolve();
    socket?.terminate();
    if (wss) {
      await closeServer(wss);
    }
    await fixture.close();
  }
}

/** Identify the message posted after the history request started. */
function isConcurrentMessage(message: ReturnType<typeof chatMessageSchema.parse>)
{
  return message.row?.id === concurrentMessage;
}

/** Detect whether Server revoked this subscription. */
function isRefusedMessage(message: ReturnType<typeof chatMessageSchema.parse>)
{
  return message.type === SessionFrame.Refused;
}

/** Finish only the rows whose access has already been checked during a list read. */
async function checkListAccess()
{
  const fixture = await directFixture();
  try {
    for (const conversationId of [secondSubject, 'one']) {

      await fixture.append(`conversation-${conversationId}`, SharedEvent.ConversationCreated, {
        conversationId, createdBy: ActorId.Alice, mode: SessionContext.Agent, assistantId: 'assistant',
      });
      const encrypted = ({ utterance: `${conversationId} title` });
      const message = {
        conversationId, authorId: ActorId.Alice, authorKind: MessageField.Human,
          contentType: MessageField.Text, ...encrypted,
      };
      await fixture.append(`conversation-${conversationId}`, SharedEvent.MessagePosted, message, false);
    }
    await fixture.runner.run(conversations);
    const originalDb = fixture.options.db;
    let removed = false;

    /** Remove a participant while another conversation summary is being loaded. */
    async function removeDuringSummary<
      Row extends Awaited<ReturnType<typeof originalDb.query>>['rows'][number],
      Arguments extends Parameters<typeof originalDb.query>,
    >(...args: Arguments)
    {
      const readingSummary = args[0].includes('SELECT type, data FROM conversation_feed');
      if (!removed && readingSummary && args[1]?.[1] === secondSubject) {
        removed = true;
        const removal = { conversationId: 'one', participantId: ActorId.Alice, removedBy: memberCarol };
        await fixture.append('conversation-one', ChatEvent.ParticipantRemoved, removal, false);
      }
      return originalDb.query<Row>(args[0], args[1]);
    }
    fixture.options.db = { query: removeDuringSummary };
    const response = await fixture.app.inject({ url: '/api/conversations', headers: fixture.headers() });
    assert.equal(response.statusCode, 200);
    assert.equal(chatListSchema.parse(response.json()).rows.length, 2);
    const bodyCheck = expect(response.body);
    bodyCheck.toContain('one-title');
  } finally {
    await fixture.close();
  }

}
it('returns list rows checked before access changes during their summaries',
  checkListAccess, serviceTimeoutMs);

/** Keep earlier messages readable when a departed member prevents another post. */
async function refusePostAfterRemoval()
{
  const fixture = await directFixture();
  try {
    await fixture.create();
    await fixture.append('member-bob', memberRemoved, {
      memberId: ActorId.Bob, removedBy: memberCarol,
    }, false);
    const response = await fixture.app.inject({
      method: 'POST', url: '/api/conversations/direct/messages', headers: fixture.headers(),
      payload: { id: 'after-removal', text: 'Must not reach a departed recipient' },
    });
    assert.equal(response.statusCode, 409);
    const read = await fixture.app.inject({
      url: '/api/conversations/direct/messages', headers: fixture.headers(),
    });
    assert.equal(read.statusCode, 200);
    const rows = await history(fixture.nats.store, 'conversation-direct', 'test');
    const mapCheck = expect(rows.map(eventType));
    mapCheck.toEqual([SharedEvent.ConversationCreated]);
  } finally {
    await fixture.close();
  }

}
it('refuses new posts after the other participant leaves but keeps history readable',
  refusePostAfterRemoval, serviceTimeoutMs);

/** Keep the direct feed visible after the last post is saved. */
async function readClosedChat()
{
  const fixture = await directFixture();
  try {
    await fixture.create();
    await fixture.append('participation-direct', ChatEvent.Closed, {
      conversationId: StartWire.Direct, closedBy: ActorId.Alice,
    }, false);
    await fixture.runner.run(conversations);
    const response = await fixture.app.inject({
      url: '/api/conversations/direct/messages', headers: fixture.headers(ActorId.Bob),
    });
    assert.equal(response.statusCode, 200);
    const feed = chatFeedSchema.parse(response.json());
    const mapCheck = expect(feed.rows.map(feedEventType));
    mapCheck.toEqual([SharedEvent.ConversationCreated, ChatEvent.Closed]);
  } finally {
    await fixture.close();
  }

}
it('keeps a closed direct chat readable',
  readClosedChat, serviceTimeoutMs);

/** Read the saved row type without exposing message contents. */
function feedEventType(row: ReturnType<typeof chatFeedSchema.parse>['rows'][number])
{
  return row.type;
}

/** Send the same refusal to an owner outside a private conversation. */
async function refuseOwnerSocket()
{
  const fixture = await directFixture();
  const inbox = socketInbox(chatMessageSchema);
  const received = inbox.frames;
  let socket: WebSocket | undefined;
  let wss: ReturnType<typeof attachWebSocketServer> | undefined;
  try {
    await fixture.create();
    const address = await fixture.app.listen({ host: '127.0.0.1', port: 0 });
    const realtime = { feed: fixture.feed, binding: fixture.options.binding, chat: fixture.options };
    wss = attachWebSocketServer(fixture.app.server, fixture.app.log, fixture.config, realtime);
    const connectionOptions = { headers: fixture.headers(memberCarol) };
    socket = new WebSocket(`${address.replace('http:', 'ws:')}/ws`, connectionOptions);
    socket.on('message', inbox.receive);
    await once(socket, 'open');
    const closed = socketClose(socket);
    const subscription = {
      type: SessionFrame.Subscribe, topic: conversationTopic, conversationId: StartWire.Direct, since: 0,
    };
    socket.send(JSON.stringify(subscription));
    const policyViolation = 1008;
    const [closeCode] = await closed;
    assert.equal(closeCode, policyViolation);
    const mapCheck = expect(received.map(messageType));
    mapCheck.toEqual([SessionFrame.Refused]);
  } finally {
    socket?.terminate();
    if (wss) {
      await closeServer(wss);
    }
    await fixture.close();
  }

}
it("refuses an owner who subscribes to another pair's direct chat",
  refuseOwnerSocket, serviceTimeoutMs);

/** Check which frames reached an unauthorised viewer. */
function messageType(message: ReturnType<typeof chatMessageSchema.parse>)
{
  return message.type;
}
