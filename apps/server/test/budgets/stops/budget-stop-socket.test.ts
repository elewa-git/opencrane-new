import { once } from 'node:events';
import { setTimeout as delay } from 'node:timers/promises';
import { WebSocket } from 'ws';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { encodeSession } from '@opencrane/auth-sessions';
import { natsFixture } from '@opencrane/nats-broker-fixture';
import { createStore } from '@opencrane/authz/client';
import { memberAuthorisation } from '@opencrane/authz/members';
import { testAuthConfig } from '@opencrane/auth-fixture';
import { connectMemberFeed } from '@opencrane/projections-database/postgres';
import { conversations } from '@opencrane/projections-conversations-feed';
import { computers } from '@opencrane/projections-computers';
import { budgetStopHandler } from '@opencrane/models/budget-stop-handler';
import { envelope } from '@opencrane/event-store/model-event';
import { history } from '@opencrane/event-store/event-history';
import { fixture, fga } from '@opencrane/models-runtime-fixture';
import { chatMessageSchema } from '@opencrane/protocol-chat-feed';
import { budgetStopStatusSchema } from '@opencrane/protocol-models-budgets';
import { buildServer } from '../../../src/server.ts';
import { attachWebSocketServer } from '../../../src/realtime/websocket.ts';

let setup: Awaited<ReturnType<typeof fixture>>;
let app: ReturnType<typeof buildServer>;
let feed: Awaited<ReturnType<typeof connectMemberFeed>>;
let wss: ReturnType<typeof attachWebSocketServer>;
let address: string;
let turnId: string;
const sockets: WebSocket[] = [];
const config = testAuthConfig({ expectedOrgId: 'org-test' });
type Frame = ReturnType<typeof chatMessageSchema.parse>;
function headers(sub = 'alice') {
  const session = { sub, orgId: 'org-test', roles: [], authTime: 0,
    exp: Math.floor(Date.now() / 1000) + 3600 };
  return { cookie: `${config.cookieName}=${encodeSession(config, session)}`,
    origin: new URL(config.redirectUri).origin };
}
function memberId(_silo: string, _issuer: string, sub: string) {
  return Promise.resolve(sub);
}
async function initialise() {
  setup = undefined!;
  app = undefined!;
  feed = undefined!;
  wss = undefined!;
  setup = await fixture();
  await setup.runner.initialise(conversations);
  await setup.runner.initialise(computers);
  await setup.runner.run(computers);
  feed = await connectMemberFeed(setup.databaseUrl!);
  const chat = { silo: 'test', store: setup.nats.store, db: setup.db, binding: setup.binding, feed: { memberId } };
  app = buildServer(config, { chat });
  const realtime = { feed, binding: setup.binding, chat };
  wss = attachWebSocketServer(app.server, app.log, config, realtime);
  address = await app.listen({ host: '127.0.0.1', port: 0 });
  await setup.append('computer-assistant', 'computer.turn_closed', {
    assistantId: 'assistant', computerId: 'computer', conversationId: 'conversation',
    turnId: 'turn', requesterId: 'alice', task: 'chat_turn', status: 'completed' });
  turnId = await message();
  await setup.runner.run(conversations);
}
async function close() {
  vi.restoreAllMocks();
  for (const socket of sockets.splice(0)) socket.terminate();
  if (wss) {
    function closeServer(resolve: () => void) { wss.close(resolve); }
    await new Promise<void>(closeServer);
  }
  await app?.close();
  await feed?.close();
  await setup?.close();
}
beforeEach(initialise, 60_000);
afterEach(close, 30_000);
async function message() {
  const encrypted = ({ utterance: 'A saved request' });
  const saved = await setup.append('conversation-conversation', 'message.posted', {
    conversationId: 'conversation', authorKind: 'human', authorId: 'alice',
    ...encrypted, contentType: 'text' });
  return saved.id;
}
async function participant() {
  const joined = await setup.append('member-bob', 'member.joined', {
    memberId: 'bob', email: 'bob@example.test', displayName: 'Bob', role: 'admin' });
  await setup.auth.handler.handle(joined, setup.db);
  const added = await setup.append('participation-conversation', 'participant.added', {
    conversationId: 'conversation', participantId: 'bob', addedBy: 'alice' });
  await setup.auth.handler.handle(added, setup.db);
}
async function stop() {
  await setup.actor.configure({ scope: 'paying_group', scopeId: 'personal-default',
    ceilingCents: 0, setBy: 'alice' });
  const rows = await history(setup.nats.store, 'budget-test', 'test');
  const saved = rows.at(-1)!.event;
  await setup.runner.run(conversations);
  const handler = budgetStopHandler(setup.nats.store, setup.db);
  await handler.handle(saved, setup.db);
  await handler.handle(saved, setup.db);
  await setup.runner.run(conversations);
  return saved.id;
}
async function connect(sub = 'alice', since = 0, generation = 0) {
  const options = { headers: headers(sub) };
  const socket = new WebSocket(`${address.replace('http:', 'ws:')}/ws`, options);
  sockets.push(socket);
  const frames: Frame[] = [];
  function receive(raw: Buffer) {
    frames.push(chatMessageSchema.parse(JSON.parse(raw.toString()) as unknown));
  }
  socket.on('message', receive);
  await once(socket, 'open');
  const subscription = { type: 'subscribe', topic: 'conversation',
    conversationId: 'conversation', since, generation };
  socket.send(JSON.stringify(subscription));
  return { socket, frames };
}
function isNotice(frame: Frame) { return String(frame.type) === 'budget_stop'; }
function isReady(frame: Frame) { return frame.type === 'ready'; }
async function ready(client: Awaited<ReturnType<typeof connect>>) {
  function hasReady() { expect(client.frames.some(isReady)).toBe(true); }
  await vi.waitFor(hasReady, { timeout: 5000 });
}
async function notice(client: Awaited<ReturnType<typeof connect>>) {
  function hasNotice() { expect(client.frames.filter(isNotice)).toHaveLength(1); }
  await vi.waitFor(hasNotice, { timeout: 5000 });
  return client.frames.find(isNotice)!;
}
async function read(sub = 'alice', id = turnId) {
  const request = { url: `/api/conversations/conversation/budget-stops?turnId=${id}`,
    headers: headers(sub) };
  return app.inject(request);
}
async function authorisedDelivery() {
  await setup.append('computer-assistant', 'computer.turn_closed', {
    assistantId: 'assistant', computerId: 'computer', conversationId: 'conversation',
    turnId, requesterId: 'alice', task: 'chat_turn', status: 'completed' });
  await participant();
  turnId = await message();
  await setup.runner.run(conversations);
  const requester = await connect();
  const participantClient = await connect('bob');
  await ready(requester);
  await ready(participantClient);
  const stopId = await stop();
  const numeric = expect.any(Number) as unknown;
  const expected = { version: 1, topic: 'conversation', type: 'budget_stop',
    conversationId: 'conversation', turnId, position: numeric,
    generation: numeric };
  expect(await notice(requester)).toEqual(expected);
  expect(await notice(participantClient)).toEqual(expected);
  const requesterReply = await read();
  expect(requesterReply.json()).toMatchObject({ status: 'stopped', stopId,
    work: [{ turnId, execution: 'not_started' }] });
  const participantReply = await read('bob');
  expect(participantReply.json()).toMatchObject({ status: 'stopped', stopId });
  expect(participantReply.body).not.toMatch(/cents/iu);
  await setup.runner.run(conversations);
  await delay(250);
  expect(requester.frames.filter(isNotice)).toHaveLength(1);
}
it('notifies the requester and participant once, with GET supplying the saved status',
  authorisedDelivery);

async function restrictedHistory() {
  await participant();
  await stop();
  const client = await connect('bob');
  await ready(client);
  expect(client.frames.filter(isNotice)).toEqual([]);
  function revealsTurn(frame: Frame) { return frame.row?.data.turnId === turnId; }
  expect(client.frames.some(revealsTurn)).toBe(false);
  expect((await read('bob')).statusCode).toBe(403);
}
it('does not notify a late participant about a turn before their visible history', restrictedHistory);

const losses = ['participant', 'member', 'silo'] as const;
async function revokedDuringLoad(loss: typeof losses[number]) {
  const client = await connect();
  await ready(client);
  const original = setup.db.query.bind(setup.db);
  const gate = Promise.withResolvers<void>();
  const entered = Promise.withResolvers<void>();
  async function query<Row extends Record<string, unknown>>(sql: string, values?: unknown[]) {
    const result = await original<Row>(sql, values);
    if (sql.startsWith('SELECT * FROM conversation_feed')) {
      entered.resolve();
      await gate.promise;
    }
    return result;
  }
  vi.spyOn(setup.db, 'query').mockImplementation(query);
  try {
    await stop();
    await entered.promise;
    const closed = once(client.socket, 'close');
    if (loss === 'silo') {
      setup.binding.silo = 'foreign';
    } else if (loss === 'member') {
      await setup.append('member-alice', 'member.removed', {
        memberId: 'alice', removedBy: 'alice' });
    } else {
      await setup.append('participation-conversation', 'participant.removed', {
        conversationId: 'conversation', participantId: 'alice', removedBy: 'alice' });
    }
    await closed;
    gate.resolve();
    await delay(200);
    expect(client.frames.filter(isNotice)).toEqual([]);
    expect((await read()).statusCode).toBe(403);
  } finally {
    gate.resolve();
  }
}
it.each(losses)('drops a late protected frame after %s access is lost', revokedDuringLoad);

async function slowHistory() {
  const client = await connect();
  await ready(client);
  const original = setup.db.query.bind(setup.db);
  let delayed = false;
  async function query<Row extends Record<string, unknown>>(sql: string, values?: unknown[]) {
    if (sql.startsWith('SELECT * FROM conversation_feed') && !delayed) {
      delayed = true;
      await delay(2200);
      await message();
    }
    return original<Row>(sql, values);
  }
  vi.spyOn(setup.db, 'query').mockImplementation(query);
  await stop();
  function hasNotice() { expect(client.frames.filter(isNotice)).toHaveLength(1); }
  await vi.waitFor(hasNotice, { timeout: 5000 });
  expect(client.socket.readyState).toBe(WebSocket.OPEN);
  expect((await read()).statusCode).toBe(200);
}
it('keeps a viewer open during slow history and unrelated chat activity', slowHistory);

async function originalTurnLookupExpires() {
  const client = await connect();
  await ready(client);
  const framesBeforeStop = [...client.frames];
  const original = setup.db.query.bind(setup.db);
  const gate = Promise.withResolvers<void>();
  const entered = Promise.withResolvers<void>();
  const finished = Promise.withResolvers<void>();
  async function query<Row extends Record<string, unknown>>(sql: string, values?: unknown[]) {
    const result = await original<Row>(sql, values);
    if (sql.startsWith('SELECT event_id, position')) {
      entered.resolve();
      await gate.promise;
      finished.resolve();
    }
    return result;
  }
  vi.spyOn(setup.db, 'query').mockImplementation(query);
  let closeCode: number | undefined;
  function recordClose(code: number) {
    closeCode = code;
  }
  client.socket.once('close', recordClose);
  try {
    await stop();
    await entered.promise;
    function closedForRecovery() {
      expect(closeCode).toBe(1013);
    }
    await vi.waitFor(closedForRecovery, { timeout: 11_000 });
    expect(client.frames).toEqual(framesBeforeStop);
    gate.resolve();
    await finished.promise;
    await delay(200);
    expect(client.frames).toEqual(framesBeforeStop);
    expect((await read()).statusCode).toBe(200);
  } finally {
    gate.resolve();
  }
}
it('closes with 1013 after ten seconds of original-turn loading and sends no late frames',
  originalTurnLookupExpires);

async function reconnectAndReplay() {
  const first = await connect();
  await ready(first);
  const cursor = first.frames.at(-1)!;
  const closed = once(first.socket, 'close');
  first.socket.close();
  await closed;
  const stopId = await stop();
  const before = await setup.nats.store.head();
  const second = await connect('alice', cursor.position, cursor.generation);
  const savedNotice = await notice(second);
  const response = await read();
  const status = budgetStopStatusSchema.parse(response.json());
  expect(status).toMatchObject({ status: 'stopped', stopId,
    work: [{ turnId, execution: 'not_started' }] });
  const disconnected = once(second.socket, 'close');
  second.socket.close();
  await disconnected;
  const third = await connect('alice', savedNotice.position, savedNotice.generation);
  await ready(third);
  expect(third.frames.filter(isNotice)).toEqual([]);
  const closedThird = once(third.socket, 'close');
  third.socket.close();
  await closedThird;
  await setup.runner.rebuild(conversations);
  expect((await read()).json()).toEqual(status);
  expect(await setup.nats.store.head()).toBe(before);
  expect(setup.received()).toBe(0);
}
it('recovers the original stop through GET after disconnect and effect-free replay',
  reconnectAndReplay);

async function unavailableData() {
  const client = await connect();
  await ready(client);
  const original = setup.db.query.bind(setup.db);
  async function query<Row extends Record<string, unknown>>(sql: string, values?: unknown[]) {
    if (sql.startsWith('SELECT event_id, position')) throw new Error('Data unavailable');
    return original<Row>(sql, values);
  }
  vi.spyOn(setup.db, 'query').mockImplementation(query);
  const closed = once(client.socket, 'close');
  await stop();
  const details: unknown[] = await closed;
  expect(details[0]).toBe(1013);
  expect(client.frames.filter(isNotice)).toEqual([]);
  const readStream = setup.nats.store.readStream.bind(setup.nats.store);
  async function* unavailable(stream: string, from?: number, deadline?: number) {
    if (stream === 'budget-test') throw new Error('Data unavailable');
    yield* readStream(stream, from, deadline);
  }
  vi.spyOn(setup.nats.store, 'readStream').mockImplementation(unavailable);
  const response = await read();
  expect(response.statusCode).toBe(503);
  expect(response.json()).toEqual({ status: 'unavailable' });
}
it('reports a data outage as unavailable without delivering protected status', unavailableData);

async function foreignMember() {
  const binding = await createStore(fga.apiUrl, 'foreign');
  const auth = memberAuthorisation(binding);
  const joined = envelope('foreign', 'member-foreign-reader', 'member.joined', {
    memberId: 'foreign-reader', email: 'foreign@example.test',
    displayName: 'Foreign reader', role: 'owner' });
  const foreign = await natsFixture();
  try {
    await foreign.seed([joined]);
    await auth.handler.handle(joined, setup.db);
    await stop();
    const client = await connect('foreign-reader');
    const details: unknown[] = await once(client.socket, 'close');
    expect(details[0]).toBe(1008);
    expect(client.frames.filter(isNotice)).toEqual([]);
    expect((await read('foreign-reader')).statusCode).toBe(403);
  } finally {
    await foreign.close();
  }
}
it('refuses a member registered only in another silo', foreignMember);

const nonHumanAuthors = ['agent', 'system'] as const;
async function nonHumanTurn(authorKind: typeof nonHumanAuthors[number]) {
  const encrypted = ({ utterance: 'An automatic message' });
  const automatic = await setup.append('conversation-conversation', 'message.posted', {
    conversationId: 'conversation', authorKind, authorId: 'assistant',
    ...encrypted, contentType: 'text' });
  const stopped = await setup.append('conversation-conversation', 'agent.turn_stop_requested', {
    conversationId: 'conversation', turnId: automatic.id, reason: 'budget', stopId: 'saved-stop' });
  await setup.runner.run(conversations);
  const client = await connect();
  await ready(client);
  function isStoppedRow(frame: Frame) {
    return frame.row?.id === stopped.id;
  }
  function isOriginalRow(frame: Frame) {
    return frame.row?.id === automatic.id;
  }
  expect(client.frames.some(isOriginalRow)).toBe(true);
  expect(client.frames.some(isStoppedRow)).toBe(false);
  expect(client.frames.filter(isNotice)).toEqual([]);
}
it.each(nonHumanAuthors)('withholds both stop frames for a message written by %s', nonHumanTurn);

const lookupCases = ['no stop', 'missing turn id'] as const;
async function unnecessaryLookup(kind: typeof lookupCases[number]) {
  if (kind === 'missing turn id') await stop();
  const original = setup.db.query.bind(setup.db);
  let lookups = 0;
  async function query<Row extends Record<string, unknown>>(sql: string, values?: unknown[]) {
    if (sql.startsWith('SELECT event_id, position')) {
      lookups++;
      throw new Error('Original-turn lookup unavailable');
    }
    const result = await original<Row>(sql, values);
    if (sql.startsWith('SELECT * FROM conversation_feed')) {
      for (const row of result.rows) {
        if (row['type'] === 'agent.turn_stop_requested') {
          // Model an incomplete read table without changing the saved event.
          const data = { conversationId: 'conversation', reason: 'budget' };
          Object.assign(row, { data });
        }
      }
    }
    return result;
  }
  vi.spyOn(setup.db, 'query').mockImplementation(query);
  const client = await connect();
  await ready(client);
  function isStopRow(frame: Frame) {
    return frame.row?.type === 'agent.turn_stop_requested';
  }
  function isRequest(frame: Frame) {
    return frame.row?.id === turnId;
  }
  expect(lookups).toBe(0);
  expect(client.frames.some(isRequest)).toBe(true);
  expect(client.frames.some(isStopRow)).toBe(false);
  expect(client.frames.filter(isNotice)).toEqual([]);
  expect(client.socket.readyState).toBe(WebSocket.OPEN);
}
it.each(lookupCases)('delivers ordinary history without an original-turn lookup: %s',
  unnecessaryLookup);

async function invalidOutboundFrame() {
  const client = await connect();
  await ready(client);
  const rawFrames: string[] = [];
  function receive(raw: Buffer) {
    rawFrames.push(raw.toString());
  }
  // Inspect the wire without client validation hiding a bad server frame.
  client.socket.removeAllListeners('message');
  client.socket.on('message', receive);
  const original = setup.db.query.bind(setup.db);
  async function query<Row extends Record<string, unknown>>(sql: string, values?: unknown[]) {
    const result = await original<Row>(sql, values);
    if (sql.startsWith('SELECT * FROM conversation_feed')) {
      for (const row of result.rows) {
        if (row['type'] === 'agent.turn_stop_requested') {
          Object.assign(row, { time: 42 });
        }
      }
    }
    return result;
  }
  vi.spyOn(setup.db, 'query').mockImplementation(query);
  let closeCode: number | undefined;
  function recordClose(code: number) {
    closeCode = code;
  }
  client.socket.once('close', recordClose);
  await stop();
  function closedForRecovery() {
    expect(closeCode).toBe(1013);
  }
  await vi.waitFor(closedForRecovery, { timeout: 2000 });
  expect(rawFrames).toEqual([]);
}
it('validates outbound frames before sending any invalid row onto the socket', invalidOutboundFrame);
