import { once } from 'node:events';
import { objectId, TupleClient } from '@opencrane/authz/client';
import { WebSocket } from 'ws';
import type { AuthConfig } from '@opencrane/auth/config';
import type { EventStore } from '@opencrane/event-store/jetstream';
import type { ChatOptions } from '../../../src/chat/options.ts';
import { sessionCookie, testAuthConfig } from '@opencrane/auth/testing/fixtures';
import { createStore } from '@opencrane/authz/client';
import { memberAuthorisation } from '@opencrane/authz/members';
import { databases, openfga } from '@opencrane/authz/testing';
import { appendEvent, event, natsFixture, type AppendEventOptions }
  from '@opencrane/event-store/testing';
import { computers } from '@opencrane/projections/computers';
import { members } from '@opencrane/projections/members';
import { pgDb, connectMemberFeed } from '@opencrane/projections/postgres';
import { ProjectionRunner } from '@opencrane/projections/runner';
import type { Query } from '@opencrane/projections/db';
import { budgets } from '@opencrane/budgets-accounting';
import { priceTableId } from '@opencrane/models-pricing';
import { createLogger } from '@opencrane/observability';
import { buildServer } from '../../../src/server.ts';
import { attachWebSocketServer } from '../../../src/realtime/websocket.ts';

export async function chatContextFixture() {
  const configOverrides = { expectedOrgId: 'org-test' };
  const config = testAuthConfig(configOverrides);
  const nats = await natsFixture();
  const fga = await openfga();
  const dbs = await databases();
  const binding = await createStore(fga.apiUrl, 'test');
  const auth = memberAuthorisation(binding);
  const database = pgDb(dbs.queue);
  const loggerOptions = { level: 'silent' };
  const logger = createLogger('context-test', loggerOptions);
  const runner = new ProjectionRunner(database, nats.store, logger);
  await runner.initialise(members);
  await runner.initialise(computers);
  await runner.initialise(budgets);
  const reads = contextReads(database);
  const feed = await connectMemberFeed(String(dbs.queue.options.connectionString));
  const chat = { silo: 'test', store: nats.store, db: reads.db, binding, feed };
  const server = await contextServer(config, chat, feed);
  const events = contextEvents(nats.store, auth, database, runner, config.issuerUrl);
  async function permitAssistant(memberId: string, assistantId: string, silo = 'test') {
    const clientOptions = { ...binding, silo };
    const client = new TupleClient(clientOptions);
    const permission = { user: objectId('person', silo, memberId), relation: 'acts_for',
      object: objectId('assistant', silo, assistantId) };
    await client.write([permission], []);
  }
  const foreignAssistant = otherSiloContext.bind(null, database, chat);
  async function close() {
    reads.release();
    await server.close();
    await feed.close();
    await nats.close();
    await dbs.close();
    await fga.close();
  }
  await events.join('alice', 'identity-alice');
  await events.join('bob', 'identity-bob');
  return { config, chat, reads, ...events, connect: server.connect,
    permitAssistant, foreignAssistant, close };
}

/** Keep the precise caller's row type through the pause before the read. */
type ProjectionRow = Awaited<ReturnType<Query['query']>>['rows'][number];
/** Forward the original parameter list and deadline without inspecting either. */
type QueryArguments = Parameters<Query['query']>;

function contextReads(database: Query) {
  let count = 0;
  let pending: Promise<void> | undefined;
  let releaseRead: (() => void) | undefined;
  let enteredRead: (() => void) | undefined;
  async function query<Row extends ProjectionRow, Values extends QueryArguments[1]>(
    sql: string, parameters?: Values, options?: QueryArguments[2],
  ) {
    if (sql.startsWith('SELECT assistant_id FROM computers')) {
      count++;
      enteredRead?.();
      await pending;
    }
    return database.query<Row>(sql, parameters, options);
  }
  function saveRelease(resolve: () => void): void {
    releaseRead = resolve;
  }
  function saveEntered(resolve: () => void): void {
    enteredRead = resolve;
  }
  function hold() {
    pending = new Promise<void>(saveRelease);
    return new Promise<void>(saveEntered);
  }

  function release(): void {
    releaseRead?.();
    pending = undefined;
    enteredRead = undefined;
  }
  function readCount(): number {
    return count;
  }
  return { db: { query }, hold, release, count: readCount };
}

function contextEvents(store: EventStore, auth: ReturnType<typeof memberAuthorisation>,
  database: Query, runner: ProjectionRunner, issuer: string) {
  async function append(options: Omit<AppendEventOptions, 'silo'>, authorise = true) {
    const appendOptions = { ...options, silo: 'test' };
    const saved = await appendEvent(store, appendOptions);
    if (authorise && auth.handler.eventTypes.includes(options.type)) {
      await auth.handler.handle(saved.event, database);
    }
    await runner.run(members);
    await runner.run(computers);
    await runner.run(budgets);
  }
  async function join(memberId: string, sub: string) {
    const joined = { subject: `member-${memberId}`, type: 'member.joined',
      principal: { kind: 'human' as const, id: sub }, data: {
        memberId, invitationId: `invite-${memberId}`, email: `${memberId}@example.test`,
        displayName: memberId, role: 'member',
        identity: { issuer, sub },
      } };
    await append(joined);
  }
  async function assistant(assistantId: string, ownerId: string, authorise = true) {
    const created = { subject: `assistant-${assistantId}`, type: 'assistant.created',
      data: { assistantId, ownerId, kind: 'personal' } };
    await append(created, authorise);
  }
  async function remove(memberId: string) {
    const removed = { subject: `member-${memberId}`, type: 'member.removed',
      data: { memberId, removedBy: 'owner' } };
    await append(removed);
  }
  async function budgetLimit(assistantId: string, ceilingCents: number) {
    const ceilingSet = { subject: 'budget-test', type: 'budget.ceiling_set',
      data: { scope: 'assistant', scopeId: assistantId, ceilingCents, setBy: 'owner' } };
    await append(ceilingSet);
  }
  async function charge(requesterId: string, model: string, settledCents: number) {
    const reservationId = `${requesterId}-${model}`;
    const modelCall = { requesterId, model, priceTableId, assistantId: `personal-${requesterId}`,
      computerId: 'computer', conversationId: 'chat', turnId: 'turn', threadId: 'thread',
      contextDigest: '0'.repeat(64) };
    const reserved = { subject: 'budget-test', type: 'budget.reserved',
      time: new Date().toISOString(),
      data: { reservationId, permitId: reservationId, amountCents: 100, modelCall,
        payingGroupId: 'installation-default', assistantId: modelCall.assistantId } };
    await append(reserved);
    const settled = { subject: 'budget-test', type: 'budget.settled',
      data: { reservationId, permitId: reservationId, settledCents } };
    await append(settled);
  }
  return { join, assistant, remove, budgetLimit, charge };
}

async function contextServer(config: AuthConfig, chat: ChatOptions,
  feed: Awaited<ReturnType<typeof connectMemberFeed>>) {
  const serverOptions = { chat };
  const app = buildServer(config, serverOptions);
  const socketOptions = {
    chat, binding: chat.binding, store: chat.store, feed,
  };
  const sockets = attachWebSocketServer(app.server, app.log, config, socketOptions);
  const listenOptions = { host: '127.0.0.1', port: 0 };
  const origin = await app.listen(listenOptions);
  const clients: WebSocket[] = [];
  async function connect(sub = 'identity-alice', budget = false) {
    const session = { sub, orgId: 'org-test', roles: [],
      authTime: 1790856000, exp: 2000000000 };
    const cookie = sessionCookie(config, session);
    const headers = { cookie: cookie.cookie, origin: new URL(config.redirectUri).origin };
    const socketOptions = { headers };
    const socketOrigin = origin.replace('http:', 'ws:');
    const socket = new WebSocket(`${socketOrigin}/ws`, socketOptions);
    clients.push(socket);
    const messages: unknown[] = [];
    function receive(data: Buffer): void {
      const text = data.toString();
      const message: unknown = JSON.parse(text);
      messages.push(message);
    }
    socket.on('message', receive);
    await once(socket, 'open');
    const firstOutcome = Promise.race([once(socket, 'close'), once(socket, 'message')]);
    const subscription = { type: 'subscribe', topic: 'chat-context',
      ...(budget ? { budget: true } : {}) };
    socket.send(JSON.stringify(subscription));
    return { socket, messages, firstOutcome };
  }
  async function close() {
    for (const client of clients) {
      client.terminate();
    }
    for (const socket of sockets.clients) {
      socket.terminate();
    }
    sockets.close();
    await app.close();
  }
  return { connect, close };
}

async function otherSiloContext(database: Query, chat: ChatOptions) {
  const binding = { ...chat.binding, silo: 'other' };
  const member = event('foreign-member', 'member-alice', 'member.joined');
  const joined = { ...member, silo: 'other', data: {
    memberId: 'alice', email: 'alice@example.test', displayName: 'Other Alice', role: 'member',
  } };
  await members.apply(database, joined, 1);
  const auth = memberAuthorisation(binding);
  await auth.handler.handle(joined, database);
  const created = event('foreign-assistant', 'assistant-foreign', 'assistant.created');
  const record = { ...created, silo: 'other', data: {
    assistantId: 'foreign', ownerId: 'alice', kind: 'personal',
  } };
  await computers.apply(database, record, 1);
  return { ...chat, silo: 'other', binding };
}
