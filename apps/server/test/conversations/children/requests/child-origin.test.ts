/** @file Recheck a child turn against changes to the original conversation. */
import { once } from 'node:events';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { setTimeout as delay } from 'node:timers/promises';
import { OpenFgaClient } from '@openfga/sdk';
import type { FastifyRequest, FastifyReply } from 'fastify';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { z } from 'zod';
import { envelope } from '@opencrane/event-store/model-event';
import { sharedChildConversationSchema } from '@opencrane/events-conversations-membership/children';
import type { EventPayload } from '@opencrane/events-definitions/types';
import { conversations } from '@opencrane/projections/conversations';
import { members } from '@opencrane/projections/members';
import { chatListSchema } from '@opencrane/protocol-chat-directory';
import { chatOriginSchema } from '@opencrane/protocol-conversations-children/origin';
import { messageJsonSchema } from '@opencrane/protocol-json';
import { childFixture, childSession } from '../../../support/conversations/sessions/child-fixture.ts';
import {
  ChatEvent, ChatStream, Conversation, Person, Mode, Join, Content, Reply, Method,
  ChatAccess,
  StartWire,
} from '../wire-examples.ts';
import { SourceCase, Delay, Origin } from './request-cases.ts';

type SavedProjection = { row: z.core.util.JSONType };
type ProxyRequest = Pick<IncomingMessage, 'url' | 'method'> & AsyncIterable<Buffer | string>;
type OriginFailure = [details: { message: string }, summary: string];
type OriginLogger = { error(...values: OriginFailure): void };
type ReadArgument = string | number | readonly string[];
type ReadRow = Record<string, z.core.util.JSONType | Date | Buffer>;
type OriginReads = {
  query(sql: string, values?: ReadArgument[]): Promise<{ rows: ReadRow[] }>;
};
type Fixture = Awaited<ReturnType<typeof childFixture>>;
let context: Fixture;
async function setup()
{
  context = await childFixture();
}
async function cleanup()
{
  vi.restoreAllMocks();
  await context.close();
}
beforeEach(setup);
afterEach(cleanup);

async function savedState()
{
  const head = await context.nats.store.head();
  const tables = await context.db.query<{ tablename: string }>(
    "SELECT tablename FROM pg_tables WHERE schemaname = 'public' ORDER BY tablename");
  const projections: SavedProjection[][] = [];
  for (const { tablename } of tables.rows) {
    const quoted = tablename.replaceAll('"', '""');
    const rows = await context.db.query<SavedProjection>(
      `SELECT to_jsonb(t) AS row FROM "${quoted}" t ORDER BY 1`);
    projections.push(rows.rows);
  }
  const client = new OpenFgaClient(context.options.binding);
  const tuples = await client.read({});
  return { head, projections, tuples: tuples.tuples };
}

function get(memberId: string = Person.Bob, conversationId: string = Conversation.Child,
  path: string = Origin.Path)
{
  const request = { url: `/api/conversations/${conversationId}/${path}`,
    headers: context.headers(memberId) };
  return context.app.inject(request);
}
async function read(code: number, memberId: string = Person.Bob,
  conversationId: string = Conversation.Child)
{
  const before = await savedState();
  const response = await get(memberId, conversationId);
  const responseStatusCheck = expect(response.statusCode, response.body);
  responseStatusCheck.toBe(code);
  const cachePolicyCheck = expect(response.headers['cache-control']);
  cachePolicyCheck.toBe('no-store');
  const reply = messageJsonSchema.parse(response.json());
  const origin = chatOriginSchema.safeParse(reply);
  if (code === 200) {
    if (!origin.success)
      throw origin.error;
    const extra = { ...origin.data, reason: Origin.Hidden };
    const acceptsExtraFields = expect(chatOriginSchema.safeParse(extra).success);
    acceptsExtraFields.toBe(false);
  }
  const savedStateCheck = expect(await savedState());
  savedStateCheck.toEqual(before);
  if (!origin.success || origin.data.status !== Origin.Linked) {
    const responseCheck = expect(response.body);
    responseCheck.not.toContain('The parent source message');
  }
  return response;
}
async function seeded()
{
  const options = { parentSource: true };
  return childSession(context, Conversation.Child, options);
}
async function joinJane()
{
  const invitation = { memberId: 'jane', invitationId: 'invite-jane',
    email: 'jane@example.test', role: ChatAccess.Member, invitedBy: 'alice',
    invitedIdentity: { issuer: context.config.issuerUrl, sub: 'jane' } };
  await context.append('member-jane', 'member.invited', invitation, false);
  const joined = { memberId: 'jane', invitationId: invitation.invitationId,
    email: invitation.email, displayName: 'Jane', role: ChatAccess.Member };
  await context.append('member-jane', 'member.joined', joined);
  await context.runner.run(members);
}
async function add(conversationId: string, participantId: string, iam = true)
{
  let data: EventPayload = { conversationId, participantId, addedBy: 'alice' };
  if (conversationId === Conversation.Child) {
    data = { ...data, contextKind: Join.SharedChild, joinKind: Join.ExplicitChild,
      reviewPosition: await context.nats.store.head(ChatStream.Child) };
  }
  await context.append(`participation-${conversationId}`, ChatEvent.ParticipantAdded, data, iam);
}
async function remove(conversationId: string, participantId: string)
{
  let data: EventPayload = { conversationId, participantId, removedBy: 'alice' };
  if (conversationId === Conversation.Child) {
    data = { ...data, contextKind: Join.SharedChild,
      reviewPosition: await context.nats.store.head(ChatStream.Child) };
  }
  await context.append(`participation-${conversationId}`, ChatEvent.ParticipantRemoved, data, false);
}

async function linked()
{
  const child = await seeded();
  const origin = sharedChildConversationSchema.parse(child.data).origin;
  const request = { url: '/api/conversations', headers: context.headers('bob') };
  const reply = await context.app.inject(request);
  const list = chatListSchema.parse(reply.json());
  function parent(row: (typeof list.rows)[number])
  {
    return row.conversationId === Conversation.Parent;
  }
  const title = list.rows.find(parent)?.title;
  const titleCheck = expect(title);
  titleCheck.toBe('the-parent-source-messag');
  const response = await read(200);
  const expected = { status: Origin.Linked, parentConversationId: Conversation.Parent,
    parentTitle: title, sourceMessageId: origin.sourceMessageId,
    sourcePosition: origin.sourcePosition };
  const responseReplyCheck = expect(messageJsonSchema.parse(response.json()));
  responseReplyCheck.toEqual(expected);
}
it('links the visible source with exactly the reader’s Conversations list title', linked);

async function restricted(kind: string)
{
  if (kind === SourceCase.Missing)
    await childSession(context);
  else
    await seeded();
  let reader = 'bob';
  if (kind !== SourceCase.Missing) {
    await joinJane();
    await add(Conversation.Child, 'jane');
    reader = 'jane';
    if (kind !== SourceCase.ChildOnly)
      await add(Conversation.Parent, 'jane');
    if (kind === SourceCase.Removed)
      await remove(Conversation.Parent, 'jane');
  }
  const readReaderCheck = expect((await read(200, reader)).body);
  readReaderCheck.toBe('{"status":"restricted"}');
}
it.each([SourceCase.ChildOnly, SourceCase.JoinedLater, SourceCase.Missing, SourceCase.Removed])(
  'returns the identical restricted body for %s', restricted);

async function removedInheritance()
{
  await seeded();
  await remove(Conversation.Parent, 'bob');
  const readCheck = expect((await read(403)).body);
  readCheck.toBe('{"status":"refused"}');
  await add(Conversation.Parent, 'bob');
  const rejoinedResponse = expect((await read(403)).body);
  rejoinedResponse.toBe('{"status":"refused"}');
}
it('never revives inherited access after parent removal and rejoining', removedInheritance);

async function foreignIds()
{
  await seeded();
  await joinJane();
  const direct = { conversationId: StartWire.Direct, createdBy: 'alice', mode: StartWire.Direct,
    participantIds: ['alice', 'bob'] };
  await context.append('conversation-direct', ChatEvent.Created, direct);
  const privateChat = { conversationId: 'private', createdBy: 'alice', mode: Mode.AgentSession,
    assistantId: 'assistant' };
  await context.append('conversation-private', ChatEvent.Created, privateChat);
  const foreignData = { ...direct, conversationId: 'foreign' };
  const foreign = envelope('other-silo', 'conversation-foreign', ChatEvent.Created, foreignData);
  await context.nats.seed([foreign]);
  const refused = await get('alice', 'missing', 'messages');
  const refusedStatusCheck = expect(refused.statusCode);
  refusedStatusCheck.toBe(403);
  for (const id of ['missing', 'foreign', Conversation.Parent, StartWire.Direct, 'private']) {
    const readAliceIdCheck = expect((await read(403, 'alice', id)).body);
    readAliceIdCheck.toBe(refused.body);
  }
  const readJaneCheck = expect((await read(403, 'jane')).body);
  readJaneCheck.toBe(refused.body);
  const removal = { memberId: 'bob', removedBy: 'alice' };
  await context.append('member-bob', 'member.removed', removal, false);
  const readCheck = expect((await read(403)).body);
  readCheck.toBe(refused.body);
}
it('matches foreign messages refusal for outsiders, inactive members and every non-child id',
  foreignIds);

async function applying(conversationId: string)
{
  await seeded();
  await joinJane();
  await add(Conversation.Child, 'jane', conversationId !== Conversation.Child);
  if (conversationId === Conversation.Parent)
    await add(Conversation.Parent, 'jane', false);
  const code = conversationId === Conversation.Child ? 425 : 200;
  const body = conversationId === Conversation.Child ? Origin.Applying : Origin.Restricted;
  const readCodeJaneCheck = expect((await read(code, 'jane')).body);
  readCodeJaneCheck.toBe(JSON.stringify({ status: body }));
}
it.each([Conversation.Parent, Conversation.Child])('classifies unapplied %s access', applying);

async function outageProxy(conversationId: string)
{
  const binding = context.options.binding;
  const original = binding.apiUrl;
  const identity = Buffer.from(JSON.stringify(['test', conversationId]));
  const object = `conversation:${identity.toString('base64url')}`;
  async function forward(request: ProxyRequest, reply: ServerResponse)
  {
    const chunks: Buffer[] = [];
    for await (const chunk of request) {
      if (!Buffer.isBuffer(chunk))
        throw new Error('Unexpected proxy body');
      chunks.push(chunk);
    }
    const encoded = Buffer.concat(chunks);
    const body = encoded.toString();
    if (request.url?.endsWith('/check') && body.includes(object)) {
      reply.writeHead(503);
      reply.end('{}');
      return;
    }
    const options = { method: request.method ?? Method.Post,
      headers: { 'content-type': 'application/json' }, body };
    const response = await fetch(original + request.url, options);
    reply.writeHead(response.status, { 'content-type': 'application/json' });
    reply.end(await response.text());
  }
  function handle(request: IncomingMessage, reply: ServerResponse)
  {
    function fail()
    {
      reply.writeHead(500);
      reply.end();
    }
    const upstream = forward(request, reply);
    void upstream.catch(fail);
  }
  const proxy = createServer(handle);
  proxy.listen(0, '127.0.0.1');
  await once(proxy, 'listening');
  const address = proxy.address();
  if (!address || typeof address === 'string')
    throw new Error('Missing proxy address');
  binding.apiUrl = `http://127.0.0.1:${address.port}`;
  async function close()
  {
    binding.apiUrl = original;
    proxy.close();
    await once(proxy, 'close');
  }
  return close;
}
async function unavailable(conversationId: string)
{
  await seeded();
  const close = await outageProxy(conversationId);
  try {
    const readCheck = expect((await read(503)).body);
    readCheck.toBe('{"status":"unavailable"}');
  } finally {
    await close();
  }
}
it.each([Conversation.Parent, Conversation.Child])('keeps %s IAM outages retryable', unavailable,
  60_000);

async function sourceGuard(field: string)
{
  const child = await seeded();
  const sourcePosition = sharedChildConversationSchema.parse(child.data).origin.sourcePosition;
  const logged: OriginFailure[] = [];
  function recordError(...values: OriginFailure)
  {
    logged.push(values);
  }
  function capture(request: FastifyRequest, _reply: FastifyReply, done: () => void)
  {
    const errorSpy = vi.spyOn<OriginLogger, 'error'>(request.log, 'error');
    errorSpy.mockImplementation(recordError);
    done();
  }
  context.app.addHook('onRequest', capture);
  const original = context.nats.store.readStream.bind(context.nats.store);
  let sourceRead = false;
  async function* readStream(...args: Parameters<typeof original>)
  {
    const [subject, from = 1] = args;
    for await (const row of original(...args)) {
      if (subject === ChatStream.Parent && from === sourcePosition) {
        sourceRead = true;
        if (field === SourceCase.Outage)
          throw new Error('Store unavailable: parent');
        const changed = structuredClone(row);
        if (field === SourceCase.Position)
          changed.sequence += 1;
        if (field === SourceCase.Identifier)
          changed.event.id = 'different-source';
        if (field === SourceCase.Event)
          changed.event.type = ChatEvent.Closed;
        if (field === SourceCase.Silo)
          changed.event.silo = 'another';
        if (field === SourceCase.Parent)
          changed.event.data = { conversationId: 'another' };
        yield changed;
      } else
        yield row;
    }
  }
  const readStreamSpy = vi.spyOn(context.nats.store, 'readStream');
  readStreamSpy.mockImplementation(readStream);
  const response = await read(field === SourceCase.Outage ? 503 : 200);
  const sourceReadCheck = expect(sourceRead);
  sourceReadCheck.toBe(true);
  const status = field === SourceCase.Outage ? Reply.Unavailable : Origin.Restricted;
  const responseCheck = expect(response.body);
  responseCheck.toBe(JSON.stringify({ status }));
  if (field === SourceCase.Outage) {
    const loggedCheck = expect(logged);
    loggedCheck.toHaveLength(1);
  }
  const stringifyLoggedCheck = expect(JSON.stringify(logged));
  stringifyLoggedCheck.not.toContain(Conversation.Parent);
}
it.each([SourceCase.Position, SourceCase.Identifier, SourceCase.Event, SourceCase.Silo,
  SourceCase.Parent, SourceCase.Outage])(
  'checks the exact saved source: %s', sourceGuard);

async function delayedContent(kind: string)
{
  await seeded();
  const held = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  const original = context.nats.store.readStream.bind(context.nats.store);
  async function* readStream(subject: string, from = 1, deadline = Infinity)
  {
    if (subject === ChatStream.Parent && from > 1) {
      held.resolve();
      await release.promise;
    }
    yield* original(subject, from, deadline);
  }
  const query = context.db.query.bind(context.db);
  const delayedQuery: OriginReads['query'] = async function delayedQuery(sql, values)
  {
    if (sql.includes('WITH visible_first')) {
      held.resolve();
      await release.promise;
    }
    return query<ReadRow>(sql, values);
  };
  if (kind === Delay.Title) {
    const querySpy = vi.spyOn<OriginReads, 'query'>(context.db, 'query');
    querySpy.mockImplementation(delayedQuery);
  } else {
    const readStreamSpy = vi.spyOn(context.nats.store, 'readStream');
    readStreamSpy.mockImplementation(readStream);
  }
  let before = await savedState();
  const reading = get();
  const pending = reading.then(completed);
  function completed(response: Awaited<ReturnType<typeof get>>)
  {
    return response;
  }
  try {
    await Promise.race([held.promise, delay(5000)]);
    if (kind === Delay.Removal) {
      await remove(Conversation.Child, 'bob');
      before = await savedState();
    } else if (kind === Delay.Timeout)
      await delay(10_100);
    else
      await delay(2100);
  } finally {
    release.resolve();
  }
  const response = await pending;
  let code = 200;
  let status: string = Origin.Linked;
  if (kind === Delay.Removal) {
    code = 403;
    status = Reply.Refused;
  } else if (kind === Delay.Timeout) {
    code = 503;
    status = Reply.Unavailable;
  }
  const responseStatusCheck = expect(response.statusCode, response.body);
  responseStatusCheck.toBe(code);
  const responseReplyCheck = expect(messageJsonSchema.parse(response.json()));
  responseReplyCheck.toMatchObject({ status });
  const cachePolicyCheck = expect(response.headers['cache-control']);
  cachePolicyCheck.toBe('no-store');
  const savedStateCheck = expect(await savedState());
  savedStateCheck.toEqual(before);
}
it.each([Delay.Source, Delay.Title, Delay.Removal, Delay.Timeout])(
  'allows slow content but checks access after source loading: %s', delayedContent);

async function viewerTitle()
{
  const child = await seeded();
  await joinJane();
  await add(Conversation.Parent, 'jane');
  const encrypted = ({ utterance: 'A later visible source' });
  const message = { conversationId: Conversation.Parent, authorId: 'alice',
    authorKind: Content.Human,
    contentType: Content.Text, ...encrypted };
  const source = await context.append(ChatStream.Parent, ChatEvent.Posted, message, false);
  const sourcePosition = await context.nats.store.head(ChatStream.Parent);
  const created = sharedChildConversationSchema.parse(child.data);
  const origin = created.origin;
  const data = { ...created, conversationId: 'later-child',
    origin: { ...origin, sourceMessageId: source.id, sourcePosition,
      intentPosition: sourcePosition + 1 } };
  await context.append('conversation-later-child', ChatEvent.Created, data);
  const explicit = { conversationId: 'later-child', participantId: 'jane', addedBy: 'alice',
    contextKind: Join.SharedChild, joinKind: Join.ExplicitChild, reviewPosition: sourcePosition };
  await context.append('participation-later-child', ChatEvent.ParticipantAdded, explicit);
  await context.runner.run(conversations);
  const request = { url: '/api/conversations', headers: context.headers('jane') };
  const reply = await context.app.inject(request);
  const list = chatListSchema.parse(reply.json());
  function parent(row: (typeof list.rows)[number])
  {
    return row.conversationId === Conversation.Parent;
  }
  const title = list.rows.find(parent)?.title;
  const titleCheck = expect(title);
  titleCheck.toBe('a-later-visible-source');
  const expected = { status: Origin.Linked, parentConversationId: Conversation.Parent,
    parentTitle: title,
    sourceMessageId: source.id, sourcePosition };
  const later = await read(200, 'jane', 'later-child');
  const laterReplyCheck = expect(messageJsonSchema.parse(later.json()));
  laterReplyCheck.toEqual(expected);
  await remove(Conversation.Parent, 'jane');
  const readJaneChildCheck = expect((await read(200, 'jane', 'later-child')).body);
  readJaneChildCheck.toBe('{"status":"restricted"}');
}
it('uses the reader’s parent history start when choosing the linked title', viewerTitle);
