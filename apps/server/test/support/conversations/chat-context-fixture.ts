/** @file Open a signed-in member’s context subscription against disposable access and budget data. */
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
import { computers } from '@opencrane/projections-computers';
import { members } from '@opencrane/projections-people-members';
import { pgDb, connectMemberFeed } from '@opencrane/projections-database/postgres';
import { ProjectionRunner } from '@opencrane/projections/runner';
import type { Query } from '@opencrane/projections/db';
import { budgets } from '@opencrane/budgets-accounting';
import { priceTableId } from '@opencrane/models-pricing';
import { createLogger } from '@opencrane/observability';
import type { LogDestination } from '@opencrane/observability/service-logger.types';
import { messageJsonSchema } from '@opencrane/protocol-json';
import { socketClose } from '../sockets/socket-close.ts';
import { socketInbox, socketMessage } from '../sockets/socket-inbox.ts';
import { buildServer } from '../../../src/server.ts';
import { attachWebSocketServer } from '../../../src/realtime/websocket.ts';

/** Use a separate access store for this installation. */
const fixtureSilo = 'test';

/** Exercise the wire values independently of the production event and subscription schemas. */
const contextExample = {
  Joined: 'member.joined',
  Removed: 'member.removed',
  AssistantCreated: 'assistant.created',
  CeilingSet: 'budget.ceiling_set',
  Reserved: 'budget.reserved',
  Settled: 'budget.settled',
  Personal: 'personal',
  Human: 'human',
  Member: 'member',
  Subscribe: 'subscribe',
  ContextTopic: 'chat-context',
  PrimaryIdentity: 'identity-alice',
  Assistant: 'assistant',
} as const;

/** Start isolated services with access for Alice and Bob and no other members. */
export async function chatContextFixture(logDestination?: LogDestination)
{
  const configOverrides = { expectedOrgId: 'org-test' };
  const config = testAuthConfig(configOverrides);
  const nats = await natsFixture();
  const fga = await openfga();
  const dbs = await databases();
  const binding = await createStore(fga.apiUrl, fixtureSilo);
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
  const chat = { silo: fixtureSilo, store: nats.store, db: reads.db, binding, feed };
  const server = await contextServer(config, chat, feed, logDestination);
  const events = contextEvents(nats.store, auth, database, runner, config.issuerUrl);
  async function permitAssistant(memberId: string, assistantId: string, silo = fixtureSilo)
  {
    const clientOptions = { ...binding, silo };
    const client = new TupleClient(clientOptions);
    const permission = { user: objectId('person', silo, memberId), relation: 'acts_for',
      object: objectId('assistant', silo, assistantId) };
    await client.write([permission], []);
  }
  const foreignAssistant = otherSiloContext.bind(null, database, chat);
  async function close()
  {
    reads.release();
    await server.close();
    await feed.close();
    await nats.close();
    await dbs.close();
    await fga.close();
  }
  await events.join('alice', contextExample.PrimaryIdentity);
  await events.join('bob', 'identity-bob');
  return { config, chat, reads, ...events, connect: server.connect,
    permitAssistant, foreignAssistant, close };
}

/** Keep the precise caller's row type through the pause before the read. */
type ProjectionRow = Awaited<ReturnType<Query['query']>>['rows'][number];
/** Forward the original parameter list and deadline without inspecting either. */
type QueryArguments = Parameters<Query['query']>;

/** Pause the next assistant lookup so a test can remove access before it returns. */
function contextReads(database: Query)
{
  let count = 0;
  let pending: Promise<void> | undefined;
  let releaseRead: (() => void) | undefined;
  let enteredRead: (() => void) | undefined;
  async function query<Row extends ProjectionRow, Values extends QueryArguments[1]>(
    sql: string, parameters?: Values, options?: QueryArguments[2],
  )
  {
    if (sql.startsWith('SELECT assistant_id FROM computers'))
    {
      count++;
      enteredRead?.();
      await pending;
    }
    return database.query<Row>(sql, parameters, options);
  }
  function saveRelease(resolve: () => void): void
  {
    releaseRead = resolve;
  }
  function saveEntered(resolve: () => void): void
  {
    enteredRead = resolve;
  }
  function hold()
  {
    pending = new Promise<void>(saveRelease);
    return new Promise<void>(saveEntered);
  }

  function release(): void
  {
    releaseRead?.();
    pending = undefined;
    enteredRead = undefined;
  }
  function readCount(): number
  {
    return count;
  }
  return { db: { query }, hold, release, count: readCount };
}

/** Record each context change and update its projections before the next check. */
function contextEvents(store: EventStore, auth: ReturnType<typeof memberAuthorisation>,
  database: Query, runner: ProjectionRunner, issuer: string)
  {
  async function append(options: Omit<AppendEventOptions, 'silo'>, authorise = true)
  {
    const appendOptions = { ...options, silo: fixtureSilo };
    const saved = await appendEvent(store, appendOptions);
    if (authorise && auth.handler.eventTypes.includes(options.type))
    {
      await auth.handler.handle(saved.event, database);
    }
    await runner.run(members);
    await runner.run(computers);
    await runner.run(budgets);
  }
  async function join(memberId: string, sub: string)
  {
    const joined = { subject: `member-${memberId}`, type: contextExample.Joined,
      principal: { kind: contextExample.Human, id: sub }, data: {
        memberId, invitationId: `invite-${memberId}`, email: `${memberId}@example.test`,
        displayName: memberId, role: contextExample.Member,
        identity: { issuer, sub },
      } };
    await append(joined);
  }
  async function assistant(assistantId: string, ownerId: string, authorise = true)
  {
    const created = { subject: `assistant-${assistantId}`, type: contextExample.AssistantCreated,
      data: { assistantId, ownerId, kind: contextExample.Personal } };
    await append(created, authorise);
  }
  async function remove(memberId: string)
  {
    const removed = { subject: `member-${memberId}`, type: contextExample.Removed,
      data: { memberId, removedBy: 'owner' } };
    await append(removed);
  }
  async function budgetLimit(assistantId: string, ceilingCents: number)
  {
    const ceilingSet = { subject: 'budget-test', type: contextExample.CeilingSet,
      data: { scope: contextExample.Assistant, scopeId: assistantId, ceilingCents, setBy: 'owner' } };
    await append(ceilingSet);
  }
  async function charge(requesterId: string, model: string, settledCents: number)
  {
    const reservationId = `${requesterId}-${model}`;
    const modelCall = { requesterId, model, priceTableId, assistantId: `personal-${requesterId}`,
      computerId: 'computer', conversationId: 'chat', turnId: 'turn', threadId: 'thread',
      contextDigest: '0'.repeat(64) };
    const reserved = { subject: 'budget-test', type: contextExample.Reserved,
      time: new Date().toISOString(),
      data: { reservationId, permitId: reservationId, amountCents: 100, modelCall,
        payingGroupId: 'installation-default', assistantId: modelCall.assistantId } };
    await append(reserved);
    const settled = { subject: 'budget-test', type: contextExample.Settled,
      data: { reservationId, permitId: reservationId, settledCents } };
    await append(settled);
  }
  return { join, assistant, remove, budgetLimit, charge };
}

/** Check the first notification without changing how later frames are read. */
async function initialMessage(socket: WebSocket)
{
  return socketMessage.parse(await once(socket, 'message'));
}

/** Serve the real socket route and close every connection with the fixture. */
async function contextServer(config: AuthConfig, chat: ChatOptions,
  feed: Awaited<ReturnType<typeof connectMemberFeed>>, logDestination?: LogDestination)
{
  const serverOptions = logDestination === undefined ? { chat } : { chat, logDestination };
  const app = buildServer(config, serverOptions);
  const socketOptions = {
    chat, binding: chat.binding, store: chat.store, feed,
  };
  const sockets = attachWebSocketServer(app.server, app.log, config, socketOptions);
  const listenOptions = { host: '127.0.0.1', port: 0 };
  const origin = await app.listen(listenOptions);
  const clients: WebSocket[] = [];
  /** Save checked JSON so each test can inspect all fields, including unexpected ones. */
  async function connect(sub: string = contextExample.PrimaryIdentity, budget = false)
  {
    const session = { sub, orgId: 'org-test', roles: [],
      authTime: 1790856000, exp: 2000000000 };
    const cookie = sessionCookie(config, session);
    const headers = { cookie: cookie.cookie, origin: new URL(config.redirectUri).origin };
    const socketOptions = { headers };
    const socketOrigin = origin.replace('http:', 'ws:');
    const socket = new WebSocket(`${socketOrigin}/ws`, socketOptions);
    clients.push(socket);
    const { frames: messages, receive } = socketInbox(messageJsonSchema);
    socket.on('message', receive);
    await once(socket, 'open');
    const firstOutcome = Promise.race([socketClose(socket), initialMessage(socket)]);
    const subscription = { type: contextExample.Subscribe, topic: contextExample.ContextTopic,
      ...(budget ? { budget: true } : {}) };
    socket.send(JSON.stringify(subscription));
    return { socket, messages, firstOutcome };
  }
  async function close()
  {
    for (const client of clients)
    {
      client.terminate();
    }
    for (const socket of sockets.clients)
    {
      socket.terminate();
    }
    sockets.close();
    await app.close();
  }
  return { connect, close };
}

/** Set up a second silo where the same member ID refers to someone else. */
async function otherSiloContext(database: Query, chat: ChatOptions)
{
  const binding = { ...chat.binding, silo: 'other' };
  const member = event('foreign-member', 'member-alice', contextExample.Joined);
  const joined = { ...member, silo: 'other', data: {
    memberId: 'alice', email: 'alice@example.test', displayName: 'Other Alice', role: contextExample.Member,
  } };
  await members.apply(database, joined, 1);
  const auth = memberAuthorisation(binding);
  await auth.handler.handle(joined, database);
  const created = event('foreign-assistant', 'assistant-foreign', contextExample.AssistantCreated);
  const record = { ...created, silo: 'other', data: {
    assistantId: 'foreign', ownerId: 'alice', kind: contextExample.Personal,
  } };
  await computers.apply(database, record, 1);
  return { ...chat, silo: 'other', binding };
}
