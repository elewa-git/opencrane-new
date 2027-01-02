/** @file Check access to long histories while membership and live turns change. */
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { setTimeout as delay } from 'node:timers/promises';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';

import { WebSocket } from 'ws';
import { z } from 'zod';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import type { EventPayload } from '@opencrane/events-definitions/types';
import { turnCommand } from '@opencrane/computers-lifecycle/turns';
import { BudgetActor } from '@opencrane/budgets-actor';
import { chatFeedSchema } from '@opencrane/protocol-chat-feed';
import { sessionCookie, testAuthConfig } from '@opencrane/auth-fixture';
import { createStore } from '@opencrane/authz/client';
import { memberAuthorisation } from '@opencrane/authz/members';
import { databases, openfga, until } from '@opencrane/authz-fixture';
import { appendEvent, natsFixture, type AppendEventOptions } from '@opencrane/nats-broker-fixture';
import { envelope } from '@opencrane/event-store/model-event';
import { history } from '@opencrane/event-store/event-history';
import { computers } from '@opencrane/projections-computers';
import { conversations } from '@opencrane/projections-conversations-feed';
import { members } from '@opencrane/projections-people-members';
import { connectMemberFeed, pgDb } from '@opencrane/projections-database/postgres';
import { ProjectionRunner } from '@opencrane/projections/runner';
import { createLogger } from '@opencrane/observability';

import { completeWelcome } from '../../support/onboarding/completed-welcome.ts';
import { attachWebSocketServer } from '../../../src/realtime/websocket.ts';
import { buildServer } from '../../../src/server.ts';
import { Reply } from '../children/wire-examples.ts';
import {
  AccessRole, ActorId, AssistantKind, HttpMethod, MessageField, SessionContext, SessionFrame,
  SharedEvent, WorkStatus,
} from '../examples.ts';

const personalComputer = 'computer-personal';

const config = testAuthConfig({ expectedOrgId: 'org-test' });
const socketRow = z.object({ type: z.string() });
const socketMessageSchema = z.object({
  type: z.string(), row: socketRow.optional(),
});
let nats: Awaited<ReturnType<typeof natsFixture>>;
let fga: Awaited<ReturnType<typeof openfga>>;
let dbs: Awaited<ReturnType<typeof databases>>;
let app: ReturnType<typeof buildServer>;
let auth: ReturnType<typeof memberAuthorisation>;
let runner: ProjectionRunner;
let directory: string;
let chat: NonNullable<Parameters<typeof buildServer>[1]>['chat'];
let counter = 0;
type AuthorisedFixtureOptions = {
  subject: AppendEventOptions['subject'];
  type: AppendEventOptions['type'];
  data: EventPayload;
};

async function appendAndAuthorise(options: AuthorisedFixtureOptions)
{
  const { subject, type, data } = options;
  const record = envelope('test', subject, type, data, `read-fixture-${++counter}`);
  record.source = 'opencrane-server';
  if (type === SharedEvent.MemberJoined) {
    const membership = z.object({ memberId: z.string() });
    const joined = membership.parse(data);
    record.principal = { kind: MessageField.Human, id: joined.memberId };
  }
  const saved = await appendEvent(nats.store, {
    silo: record.silo, subject, type, data: record.data, id: record.id,
    source: record.source, principal: record.principal, time: record.time,
    commandId: record.commandId,
  });
  if (auth.handler.eventTypes.includes(type)) {
    await auth.handler.handle(saved.event, pgDb(dbs.queue));
  }
  return saved.event;
}
function memberId(_silo: string, _issuer: string, sub: string)
{
  return Promise.resolve(sub);
}
type ChatRequest =
  | { id: string; conversationId: string; assistantId: string }
  | { id: string; text: string }
  | { id: string; stopTurnId: string };

function request(
  method: typeof HttpMethod[keyof typeof HttpMethod],
  url: string,
  payload?: ChatRequest,
  sub: string = ActorId.Owner,
)
{
  const headers = {
    origin: 'https://app.example.test', 'content-type': 'application/json',
    cookie: sessionCookie(config, { sub, orgId: 'org-test',
      roles: [], authTime: 1790856000, exp: 2000000000 }).cookie,
  };
  return app.inject({ method, url, headers, ...(payload ? { payload: JSON.stringify(payload) } : {}) });
}
async function initialise()
{
  nats = await natsFixture();
  fga = await openfga();
  dbs = await databases();
  directory = await mkdtemp(`${tmpdir()}/chat-reads-`);
  const binding = await createStore(fga.apiUrl, 'test');
  auth = memberAuthorisation(binding);
  const db = pgDb(dbs.queue);
  runner = new ProjectionRunner(db, nats.store, createLogger('chat-reads-test', { level: 'silent' }));
  await runner.initialise(members);
  await runner.initialise(computers);
  await runner.initialise(conversations);
  await appendAndAuthorise({
    subject: 'member-alice', type: SharedEvent.MemberInvited, data: {
      memberId: 'alice', role: AccessRole.Member, email: 'alice@example.test', invitedBy: 'owner',
      invitationId: 'invite-alice', invitedIdentity: { issuer: config.issuerUrl, sub: 'alice' },
    }
  });
  await appendAndAuthorise({
    subject: 'member-alice', type: SharedEvent.MemberJoined, data: {
      memberId: 'alice', role: AccessRole.Member, email: 'alice@example.test', displayName: 'Alice',
      invitationId: 'invite-alice',
    }
  });
  await appendAndAuthorise({
    subject: 'assistant-personal', type: SharedEvent.AssistantCreated, data: {
      assistantId: 'personal', ownerId: 'alice', kind: AssistantKind.Personal,
    }
  });
  await appendAndAuthorise({
    subject: 'computer-personal', type: SharedEvent.ComputerClaimed, data: {
      assistantId: 'personal', computerId: 'personal-computer', generation: 1,
      tokenId: 'token:test',
    }
  });
  await appendAndAuthorise({
    subject: 'computer-personal', type: SharedEvent.ComputerReady, data: {
      assistantId: 'personal', computerId: 'personal-computer', generation: 1, podUid: 'pod',
    }
  });
  const budget = new BudgetActor(nats.store, 'test');
  await budget.start(2000, 20000, 'personal-default');
  await runner.run(members);
  chat = { silo: 'test', store: nats.store, db, binding,
    feed: { memberId } };
  app = buildServer(config, { chat });
}
beforeAll(initialise, 120_000);
async function close()
{
  await app?.close();
  await nats?.close();
  await dbs?.close();
  await fga?.close();
  if (directory)
    await rm(directory, { recursive: true, force: true });
}
afterAll(close);

const inputCheckConversation = 'input-check';
const inputCheckSubject = `conversation-${inputCheckConversation}`;
const inputCheckPath = `/api/conversations/${inputCheckConversation}`;

async function expectInputRefusal(url: string)
{
  const response = await request(HttpMethod.Read, url, undefined, ActorId.Alice);
  expect(response.statusCode).toBe(400);
  const body = response.json<{ status: string }>();
  expect(body).toEqual({ status: Reply.Refused });
}

async function invalidHistoryInput()
{
  assert(chat);
  const lookup = vi.spyOn(chat.feed, 'memberId');
  try {
    lookup.mockRejectedValueOnce(new z.ZodError([]));
    await expectInputRefusal(`${inputCheckPath}/messages`);
  } finally {
    lookup.mockRestore();
  }
}

it('refuses a direct Zod validation error when reading history', invalidHistoryInput);

async function invalidChildInput()
{
  const readStream = nats.store.readStream.bind(nats.store);
  function rejectGroupRead(...args: Parameters<typeof readStream>)
  {
    if (args[0] === inputCheckSubject)
      throw new z.ZodError([]);
    return readStream(...args);
  }
  const reads = vi.spyOn(nats.store, 'readStream');
  try {
    reads.mockImplementation(rejectGroupRead);
    await expectInputRefusal(`${inputCheckPath}/children/child-check`);
  } finally {
    reads.mockRestore();
  }
}

it('refuses a direct Zod validation error when checking a child request', invalidChildInput);

let stalePublicationPosition = 0;

async function prepareStalePublicationHistory()
{
  await appendAndAuthorise({
    subject: 'conversation-stale-publication', type: SharedEvent.ConversationCreated, data: {
      conversationId: 'stale-publication', mode: SessionContext.Agent,
      assistantId: 'personal', createdBy: 'alice',
    },
  });
  await appendAndAuthorise({
    subject: 'conversation-stale-publication', type: SharedEvent.MessagePosted, data: {
      conversationId: 'stale-publication', authorId: 'alice', authorKind: MessageField.Human,
      contentType: MessageField.Text, utterance: 'Keep this message readable.',
    },
  });
  const publication = await appendAndAuthorise({
    subject: 'conversation-stale-publication', type: SharedEvent.PublicationStarted, data: {
      conversationId: 'stale-publication', turnId: 'old-turn', digest: 'a'.repeat(64),
    },
  });
  stalePublicationPosition = await nats.store.head();
  await runner.run(conversations);
  const values = ['test', 'stale-publication', stalePublicationPosition, publication.id,
    publication.type, JSON.stringify(publication.data), publication.time];
  // Recreate the row an older worker saved, without rebuilding the read table.
  await dbs.queue.query('INSERT INTO conversation_feed VALUES ($1,$2,$3,$4,$5,$6,$7)', values);
}

async function readsPastStalePublication(query: string)
{
  const response = await request(HttpMethod.Read, `/api/conversations/stale-publication/messages${query}`,
    undefined, 'alice');
  expect(response.statusCode, response.body).toBe(200);
  const feed = chatFeedSchema.parse(response.json());
  function rowType(row: (typeof feed.rows)[number])
  {
    return row.type;
  }
  expect(feed.rows.map(rowType)).toEqual([SharedEvent.ConversationCreated, SharedEvent.MessagePosted]);
  assert.equal(feed.rows[1]?.data.text, 'Keep this message readable.');
  assert.equal(feed.position, stalePublicationPosition);
  const responseBodyCheck = expect(response.body);
  responseBodyCheck.not.toContain('old-turn');
  responseBodyCheck.not.toContain('a'.repeat(64));
  const denied = await request(HttpMethod.Read, `/api/conversations/stale-publication/messages${query}`,
    undefined, 'owner');
  assert.equal(denied.statusCode, 403);
}
const staleHistoryQueries = ['', '?since=0', '?tail=50', '?before=9007199254740991&limit=50'];

async function listsSixtySessions()
{
  for (let index = 0; index < 60; index++) {
    const conversationId = `personal-${index}`;
    const input = { id: `create-${index}`, conversationId, assistantId: 'personal' };
    const response = await request(HttpMethod.Write, '/api/conversations', input, 'alice');
    expect(response.statusCode, response.body).toBe(200);
    const rows = await history(nats.store, `conversation-${conversationId}`, 'test');
    await auth.handler.handle(rows[0]!.event, pgDb(dbs.queue));
  }
  await runner.run(conversations);
  const rows: { conversationId: string }[] = [];
  let nextCursor: string | null = null;
  do {
    let url = '/api/conversations';
    if (nextCursor)
      url += `?cursor=${encodeURIComponent(nextCursor)}`;
    const response = await request(HttpMethod.Read, url, undefined, 'alice');
    expect(response.statusCode, response.body).toBe(200);
    const result = response.json<{ rows: { conversationId: string }[];
      nextCursor: string | null }>();
    expect(result.rows).toHaveLength(20);
    rows.push(...result.rows);
    expect(rows.length).toBeLessThanOrEqual(60);
    nextCursor = result.nextCursor;
  } while (nextCursor);
  expect(rows).toHaveLength(60);
  function conversationId(row: typeof rows[number])
  {
    return row.conversationId;
  }
  const conversationIds = rows.map(conversationId);
  assert.equal(new Set(conversationIds).size, 60);
}
it('lists 60 personal sessions', listsSixtySessions, 120_000);

async function readsDuringTurnChanges()
{
  let stopped = false;
  async function reportTurns()
  {
    let turn = 0;
    while (!stopped) {
      const turnId = `http-turn-${++turn}`;
      await appendAndAuthorise({
        subject: 'conversation-personal-0', type: SharedEvent.TurnStarted, data: {
          conversationId: 'personal-0', turnId, assistantId: 'personal',
        }
      });
      await appendAndAuthorise({
        subject: 'conversation-personal-0', type: SharedEvent.TurnCompleted, data: {
          conversationId: 'personal-0', turnId,
        }
      });
      await delay(5);
    }
  }
  const reporting = reportTurns();
  try {
    for (let index = 0; index < 20; index++) {
      const response = await request(HttpMethod.Read, '/api/conversations/personal-0/messages',
        undefined, 'alice');
      expect(response.statusCode, response.body).toBe(200);
    }
  } finally {
    stopped = true;
    await reporting;
  }
}
it('reads a transcript while turns start and end', readsDuringTurnChanges);

async function reportSocketTurn(turnId: string)
{
  await appendAndAuthorise({
    subject: 'conversation-personal-1', type: SharedEvent.TurnStarted, data: {
      conversationId: 'personal-1', turnId, assistantId: 'personal',
    }
  });
  await appendAndAuthorise({
    subject: 'conversation-personal-1', type: SharedEvent.TurnCompleted, data: {
      conversationId: 'personal-1', turnId,
    }
  });
}

async function streamsDuringTurnChanges()
{
  if (!chat)
    throw new Error('Missing chat fixture');
  const feed = await connectMemberFeed(dbs.queue.options.connectionString!);
  const address = await app.listen({ host: '127.0.0.1', port: 0 });
  const realtime = { feed, binding: auth.binding, chat: { ...chat, feed } };
  const websocketServer = attachWebSocketServer(app.server, app.log, config, realtime);
  const session = { sub: 'alice', orgId: 'org-test', roles: [],
    authTime: 1790856000, exp: 2000000000 };
  const headers = { origin: 'https://app.example.test',
    cookie: sessionCookie(config, session).cookie };
  const socket = new WebSocket(`${address.replace('http:', 'ws:')}/ws`, { headers });
  const messages: z.infer<typeof socketMessageSchema>[] = [];
  function collect(raw: Buffer)
  {
    messages.push(socketMessageSchema.parse(JSON.parse(raw.toString())));
  }
  function closeServer(resolve: () => void)
  {
    websocketServer.close(resolve);
  }
  function receivedReady()
  {
    return messages.some(isReady) || socket.readyState === WebSocket.CLOSED;
  }
  function isReady(message: typeof messages[number])
  {
    return message.type === SessionFrame.Ready;
  }
  function receivedCompletion()
  {
    return messages.some(isCompletion) || socket.readyState === WebSocket.CLOSED;
  }
  function isCompletion(message: typeof messages[number])
  {
    return message.row?.type === SharedEvent.TurnCompleted;
  }
  let stopped = false;
  async function reportTurns()
  {
    let turn = 0;
    while (!stopped) {
      const turnId = `socket-turn-${++turn}`;
      await reportSocketTurn(turnId);
      await delay(5);
    }
  }
  socket.on('message', collect);
  let reporting: Promise<void> | undefined;
  try {
    await once(socket, 'open');
    const subscription = { type: SessionFrame.Subscribe, topic: 'conversation',
      conversationId: 'personal-1', since: 0 };
    socket.send(JSON.stringify(subscription));
    await until(receivedReady);
    assert.equal(socket.readyState, WebSocket.OPEN);
    await delay(500);
    assert.equal(socket.readyState, WebSocket.OPEN);
    await appendAndAuthorise({
      subject: 'member-alice', type: SharedEvent.MemberRoleChanged, data: {
        memberId: 'alice', previousRole: AccessRole.Member, newRole: AccessRole.Member, changedBy: 'owner',
      }
    });
    await delay(200);
    assert.equal(socket.readyState, WebSocket.OPEN);
    reporting = reportTurns();
    for (let index = 0; index < 4; index++) {
      await delay(100);
      await runner.run(conversations);
    }
    await until(receivedCompletion);
    assert.equal(socket.readyState, WebSocket.OPEN);
    assert.equal(messages.some(isCompletion), true);
  } finally {
    stopped = true;
    await reporting;
    socket.terminate();
    await new Promise<void>(closeServer);
    await feed.close();
  }
}
it('keeps a live transcript socket open while turns start and end', streamsDuringTurnChanges);

// Reuse the personal-history probe with assertions on admission, posting and Stop.
async function usesLongPersonalConversation()
{
  await completeWelcome(nats.store);
  if (!chat)
    throw new Error('Missing chat fixture');
  const posted = await request(HttpMethod.Write, '/api/conversations/personal-2/messages',
    { id: 'long-message', text: 'A long answer' }, 'alice');
  expect(posted.statusCode, posted.body).toBe(200);
  const events: ReturnType<typeof envelope>[] = [];
  for (let index = 0; index < 1500; index++) {
    const data = { conversationId: 'personal-2', turnId: 'long-message', messageId: 'answer',
      contentType: MessageField.Text, ...({ utterance: `Part ${index}` }) };
    const record = envelope('test', 'conversation-personal-2', SharedEvent.MessageDelta,
      data, `long-delta-${index}`);
    record.source = 'computer-bridge';
    record.principal = { kind: MessageField.Agent, id: 'personal' };
    events.push(record);
  }
  for (let offset = 0; offset < events.length; offset += 100) {
    const batch = events.slice(offset, offset + 100);
    await nats.seed(batch);
  }
  const context = { silo: 'test', assistantId: 'personal', computerId: 'personal-computer' };
  const input = { conversationId: 'personal-2', turnId: 'long-message',
    threadId: 'long-thread', status: WorkStatus.Started };
  const admitted = await turnCommand(nats.store, context, input);
  assert.equal(admitted?.turnId, 'long-message');
  const followUp = await request(HttpMethod.Write, '/api/conversations/personal-2/messages',
    { id: 'long-follow-up', text: 'Another question' }, 'alice');
  expect(followUp.statusCode, followUp.body).toBe(200);
  const stopped = await request(HttpMethod.Write, '/api/conversations/personal-2/messages',
    { id: 'long-stop', stopTurnId: 'long-message' }, 'alice');
  expect(stopped.statusCode, stopped.body).toBe(200);
}
it('admits, posts and stops a personal conversation with 1500 events',
  usesLongPersonalConversation, 120_000);

// Reuse the follow-up probe to check that messages do not change personal turn access.
async function admitsWhilePostingFollowUp()
{
  await completeWelcome(nats.store);
  const created = await request(HttpMethod.Write, '/api/conversations',
    { id: 'create-follow-up', conversationId: 'follow-up', assistantId: 'personal' }, 'alice');
  expect(created.statusCode, created.body).toBe(200);
  const rows = await history(nats.store, 'conversation-follow-up', 'test');
  await auth.handler.handle(rows[0]!.event, pgDb(dbs.queue));
  const message = await request(HttpMethod.Write, '/api/conversations/follow-up/messages',
    { id: 'initial-message', text: 'Start work' }, 'alice');
  expect(message.statusCode, message.body).toBe(200);
  const original = nats.store.readStream.bind(nats.store);
  let injected = false;
  async function* readWithFollowUp(subject: string, from?: number, deadline?: number)
  {
    if (subject === personalComputer && !injected) {
      injected = true;
      const followUp = await request(HttpMethod.Write, '/api/conversations/follow-up/messages',
        { id: 'concurrent-follow-up', text: 'And also this' }, 'alice');
      expect(followUp.statusCode, followUp.body).toBe(200);
    }
    yield* original(subject, from, deadline);
  }
  const reads = vi.spyOn(nats.store, 'readStream');
  reads.mockImplementation(readWithFollowUp);
  try {
    const context = { silo: 'test', assistantId: 'personal', computerId: 'personal-computer' };
    const input = { conversationId: 'follow-up', turnId: 'initial-message',
      threadId: 'follow-up-thread', status: WorkStatus.Started };
    const admitted = await turnCommand(nats.store, context, input);
    assert.equal(admitted?.turnId, 'initial-message');
  } finally {
    reads.mockRestore();
  }
}
it('admits a personal turn while a follow-up message is posted', admitsWhilePostingFollowUp);

function stalePublicationHistoryChecks()
{
  beforeAll(prepareStalePublicationHistory);
  const staleHistoryReads = it.each(staleHistoryQueries);
  staleHistoryReads('reads history past a stale internal publication row: %s',
    readsPastStalePublication);
}
describe('history with rows saved by older workers', stalePublicationHistoryChecks);
