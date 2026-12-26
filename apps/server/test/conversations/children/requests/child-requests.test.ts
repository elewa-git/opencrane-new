/** @file Check access and saved intent when a member requests a side conversation. */
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { WebSocket } from 'ws';
import { encodeSession } from '@opencrane/auth/session';
import { createStore } from '@opencrane/authz/client';
import { memberAuthorisation } from '@opencrane/authz/members';
import { rebuildMembers } from '@opencrane/authz/rebuild';
import { databases, openfga, until } from '@opencrane/authz/testing';
import { reviewChildRequest, requestChild, createRequestedChild }
  from '@opencrane/conversations/children/requests';
import { chatCommand, chatHistory } from '@opencrane/conversations/commands';
import { natsFixture, event } from '@opencrane/event-store/testing';
import { childRequestedDataSchema } from '@opencrane/events-conversations-children/request';
import type { EventPayload } from '@opencrane/events-definitions/types';
import { createLogger } from '@opencrane/observability';
import { computers } from '@opencrane/projections/computers';
import { conversations, readConversation } from '@opencrane/projections/conversations';
import { connectMemberFeed, pgDb } from '@opencrane/projections/postgres';
import { ProjectionRunner } from '@opencrane/projections/runner';
import { buildServer } from '../../../../src/server.ts';
import { attachWebSocketServer } from '../../../../src/realtime/websocket.ts';
import { shortDuplicateWindowFixture, waitForDuplicateWindow }
  from '../../../support/process/events/duplicate-window.ts';
import { testAuthConfig } from '@opencrane/auth/testing/fixtures';
import {
  ChatEvent, Person, Mode, Reply, Method, SocketCommand, ChatAccess,
  StartWire,
} from '../wire-examples.ts';
import { StartCase } from './request-cases.ts';

let nats: Awaited<ReturnType<typeof natsFixture>>;
let storage: Awaited<ReturnType<typeof databases>>;
let fga: Awaited<ReturnType<typeof openfga>>;
let options: Parameters<typeof reviewChildRequest>[0];
let auth: ReturnType<typeof memberAuthorisation>;
let runner: ProjectionRunner;
let directory: string;
let counter = 0;
async function save(subject: string, type: string, data: EventPayload, apply = true)
{
  const saved = { ...event(`fixture-${++counter}`, subject, type), data };
  const command = { event: saved, expectedSequence: await nats.store.head(subject) };
  const natsStoreStatusCheck = expect((await nats.store.append(command)).status);
  natsStoreStatusCheck.toBe(Reply.Appended);
  if (apply && auth.handler.eventTypes.includes(type))
    await auth.handler.handle(saved, options.db);
  return saved;
}
async function initialise()
{
  const fixture = await natsFixture();
  await initialiseWithNats(fixture);
}
async function initialiseWithNats(fixture: typeof nats)
{
  nats = fixture;
  storage = await databases();
  fga = await openfga();
  directory = await mkdtemp(`${tmpdir()}/child-requests-`);
  const db = pgDb(storage.queue);
  const binding = await createStore(fga.apiUrl, 'test');
  options = { silo: 'test', store: nats.store, db, binding };
  auth = memberAuthorisation(binding, nats.store);
  runner = new ProjectionRunner(db, nats.reader, createLogger('child-test'));
  await runner.initialise(computers);
  await runner.initialise(conversations);
  for (const memberId of ['alice', 'bob', 'carol', 'dave']) {
    await save(`member-${memberId}`, 'member.joined', { memberId, role: ChatAccess.Member,
      email: `${memberId}@example.test`, displayName: memberId });
  }
  for (const teamId of [ChatAccess.Owners, ChatAccess.Payer]) {
    await save(`team-${teamId}`, 'team.created', { teamId, name: teamId, createdBy: 'alice' });
    await save(`team-${teamId}`, 'team.member_added', { teamId, memberId: 'alice',
      addedBy: 'alice' });
  }
  await save('assistant-assistant', 'assistant.created', { assistantId: 'assistant',
    ownerId: ChatAccess.Owners, kind: ChatAccess.Team, payingGroupId: ChatAccess.Payer });
}
beforeAll(initialise, 60_000);
async function close()
{
  await nats?.close();
  await storage?.close();
  await fga?.close();
  if (directory)
    await rm(directory, { recursive: true, force: true });
}
afterAll(close);
async function parent(mode: string = ChatAccess.Group, author: string = Person.Alice, lost = false)
{
  const conversationId = `parent-${++counter}`;
  let data: EventPayload = { conversationId, createdBy: 'alice', mode,
    participantIds: ['alice', 'bob', 'carol'] };
  if (mode === Mode.AgentSession) {
    data = { conversationId, createdBy: 'alice', mode, assistantId: 'assistant' };
  }
  if (mode === StartWire.Direct)
    data = { ...data, participantIds: ['alice', 'bob'] };
  await save(`conversation-${conversationId}`, ChatEvent.Created, data);


  const input = { id: `source-${counter}`, conversationId, text: '@Assistant source canary' };
  const context = { silo: 'test', memberId: author };
  async function post()
  {
    return chatCommand(nats.store, context, input);
  }
  if (lost)
    await loseReply(post);
  await post();
  await runner.run(conversations);
  return { conversationId, sourceMessageId: input.id, requestId: `request-${counter}`,
    assistantId: 'assistant', payingGroupId: ChatAccess.Payer, participantIds: ['alice', 'bob'] };
}
async function refusesSource(mode: string, author: string)
{
  const input = await parent(mode, author);
  const before = await nats.store.head();
  const requestCheck = expect(requestChild(options, 'alice', input));
  await requestCheck.rejects.toThrow();
  const logPositionCheck = expect(await nats.store.head());
  logPositionCheck.toBe(before);
}
it.each([[ChatAccess.Group, 'bob'], [StartWire.Direct, 'alice'], [Mode.AgentSession, 'alice']])(
  'refuses %s parent or %s source without appending', refusesSource);
async function refusesChoices(patch: object)
{
  const input = { ...await parent(), ...patch };
  const before = await nats.store.head();
  const requestCheck = expect(requestChild(options, 'alice', input));
  await requestCheck.rejects.toThrow();
  const logPositionCheck = expect(await nats.store.head());
  logPositionCheck.toBe(before);
}
const repeatedParticipants = Array<string>(98);
repeatedParticipants.fill('alice');
it.each([{ participantIds: ['bob'] }, { participantIds: ['alice', 'dave'] },
  { participantIds: repeatedParticipants }, { payingGroupId: ChatAccess.Owners },
  { sourceMessageId: 'guessed' }, { conversationId: 'guessed' },
  { assistantId: 'guessed' }, { allowanceBoundCents: 1001 }])(
  'refuses invalid review %j', refusesChoices);
async function refusesChangedAccess(kind: string)
{
  const input = await parent();
  await requestChild(options, 'alice', input);
  if (kind === StartCase.Closed) {
    await save(`participation-${input.conversationId}`, ChatEvent.Closed,
      { conversationId: input.conversationId, closedBy: 'alice' });
  } else {
    await save(`participation-${input.conversationId}`, ChatEvent.ParticipantRemoved,
      { conversationId: input.conversationId, participantId: 'alice', removedBy: 'alice' });
    await save(`participation-${input.conversationId}`, ChatEvent.ParticipantAdded,
      { conversationId: input.conversationId, participantId: 'alice', addedBy: 'bob' });
  }
  const before = await nats.store.head();
  const requestCheck = expect(requestChild(options, 'alice', input));
  await requestCheck.rejects.toThrow();
  const creationCheck = expect(createRequestedChild(options, 'alice',
    input));
  await creationCheck.rejects.toThrow();
  const logPositionCheck = expect(await nats.store.head());
  logPositionCheck.toBe(before);
}
it.each([StartCase.Closed, StartCase.Rejoined])('refuses a %s parent', refusesChangedAccess);
async function savesAndReplays()
{
  const previous = { nats, storage, fga, options, auth, runner, directory };
  const fixture = await shortDuplicateWindowFixture();
  await initialiseWithNats(fixture);
  try {
    await savesAndReplaysAfterExpiry();
  } finally {
    vi.restoreAllMocks();
    await close();
    ({ nats, storage, fga, options, auth, runner, directory } = previous);
  }
}
async function savesAndReplaysAfterExpiry()
{
  const input = await parent(ChatAccess.Group, 'alice', true);
  const initial = await chatHistory(nats.store, 'test', input.conversationId);
  const initialCheck = expect(initial);
  initialCheck.toHaveLength(2);
  const head = vi.spyOn(nats.store, 'head');
  const reads = vi.spyOn(nats.store, 'readStream');
  const reviewed = await reviewChildRequest(options, 'alice', input);
  const allowanceCheck = expect(reviewed.allowanceBoundCents);
  allowanceCheck.toBe(1000);
  async function request()
  {
    return requestChild(options, 'alice', input);
  }
  await loseReply(request);
  const intent = await request();
  const intentEventDataCheck = expect(intent.event.data);
  intentEventDataCheck.toEqual(reviewed);
  for (const [subject] of head.mock.calls) {
    if (subject) {
      const subjectCheck = expect(subject);
      subjectCheck.toMatch(/^(member|participation|assistant|team)-/u);
    }
  }
  const firstRead = reads.mock.calls[0]!;
  const firstReadEntryCheck = expect(firstRead[0]);
  firstReadEntryCheck.toBe(`conversation-${input.conversationId}`);
  const historyDeadlineCheck = expect(firstRead[2]);
  historyDeadlineCheck.toBeGreaterThan(performance.now() + 5000);
  head.mockRestore();
  reads.mockRestore();
  for (const patch of [{ participantIds: ['alice'] }, { assistantId: 'other' },
    { payingGroupId: ChatAccess.Owners }, { allowanceBoundCents: 999 }]) {
    const changedRequestCheck = expect(requestChild(options, 'alice', { ...input,
      ...patch }));
    await changedRequestCheck.rejects.toThrow();
  }
  async function create()
  {
    return createRequestedChild(options, 'alice', input);
  }
  await loseReply(create);
  await waitForDuplicateWindow(nats);
  const positionAfterLoss = await nats.store.head();
  const source = { id: input.sourceMessageId, conversationId: input.conversationId,
    text: '@Assistant source canary' };
  await chatCommand(nats.store, { silo: 'test', memberId: 'alice' }, source);
  const logPositionCheck = expect(await nats.store.head());
  logPositionCheck.toBe(positionAfterLoss);
  const retry = await requestChild(options, 'alice', { ...input, requestId: 'another-request' });
  const retryCheck = expect(retry);
  retryCheck.toEqual(intent);
  const child = await createRequestedChild(options, 'alice', input);
  const creationCheck = expect(await createRequestedChild(options, 'alice',
    input));
  creationCheck.toEqual(child);
  const childEventDataCheck = expect(child.event.data);
  childEventDataCheck.toMatchObject({ initialJoins: reviewed.initialJoins,
    origin: { intentEventId: intent.event.id, intentPosition: intent.sequence,
      firstInputId: reviewed.firstInputId, requestId: input.requestId } });
  await auth.handler.handle(child.event, options.db);
  await runner.run(conversations);
  const before = await readConversation(options.db, 'test', input.conversationId);
  const beforeRowsCheck = expect(before.rows);
  beforeRowsCheck.toHaveLength(2);
  const position = await nats.store.head();
  await runner.rebuild(conversations);
  const replayedRowsCheck = expect((await readConversation(options.db, 'test',
    input.conversationId)).rows);
  replayedRowsCheck.toEqual(before.rows);
  const rebuilt = await rebuildMembers(fga.apiUrl, 'test', nats.reader,
    { verifyAgainst: options.binding });
  const rebuiltVerifiedCheck = expect(rebuilt.verified);
  rebuiltVerifiedCheck.toBe(true);
  const finalPositionCheck = expect(await nats.store.head());
  finalPositionCheck.toBe(position);
  const childRows = await chatHistory(nats.store, 'test', reviewed.childConversationId);
  const childRowsCheck = expect(childRows);
  childRowsCheck.toHaveLength(1);
}
it('freezes one intent and child across lost replies, expired deduplication and replay',
  savesAndReplays);

async function refusesMembership(teamId: string)
{
  const input = await parent();
  await save(`team-${teamId}`, 'team.member_removed',
    { teamId, memberId: 'alice', removedBy: 'alice' });
  const before = await nats.store.head();
  const requestCheck = expect(requestChild(options, 'alice', input));
  await requestCheck.rejects.toThrow();
  const logPositionCheck = expect(await nats.store.head());
  logPositionCheck.toBe(before);
  await save(`team-${teamId}`, 'team.member_added',
    { teamId, memberId: 'alice', addedBy: 'alice' });
}
it.each([ChatAccess.Owners, ChatAccess.Payer])('refuses missing %s membership', refusesMembership);
async function keepsFrozenAudience()
{
  const input = await parent();
  const intent = await requestChild(options, 'alice', input);
  await save(`participation-${input.conversationId}`, ChatEvent.ParticipantRemoved,
    { conversationId: input.conversationId, participantId: 'bob', removedBy: 'alice' });
  const before = await nats.store.head();
  const reviewCheck = expect(reviewChildRequest(options, 'alice', input));
  await reviewCheck.rejects.toThrow();
  const logPositionCheck = expect(await nats.store.head());
  logPositionCheck.toBe(before);
  const child = await createRequestedChild(options, 'alice', input);
  const recorded = childRequestedDataSchema.parse(intent.event.data);
  const childEventDataCheck = expect(child.event.data);
  childEventDataCheck.toMatchObject({ initialJoins: recorded.initialJoins });
  await save('member-bob', 'member.removed', { memberId: 'bob', removedBy: 'alice',
    reason: ChatAccess.Left });
  await refusesChoices({});
}
it('never substitutes people for a removed audience member and refuses inactive people',
  keepsFrozenAudience);

type ChildCommand = typeof chatCommand | typeof requestChild | typeof createRequestedChild;

async function loseReply(action: () => ReturnType<ChildCommand>)
{
  const original = nats.store.append.bind(nats.store);
  const append = vi.spyOn(nats.store, 'append');
  async function losesReply(command: Parameters<typeof original>[0]): Promise<never>
  {
    await original(command);
    throw new Error('Lost reply');
  }
  append.mockImplementationOnce(losesReply);
  try {
    const actionCheck = expect(action());
    await actionCheck.rejects.toThrow('Lost reply');
  } finally {
    append.mockRestore();
  }
}
async function parentReaders(conversationId: string)
{
  const config = testAuthConfig({ expectedOrgId: 'org-test' });
  const feed = await connectMemberFeed(storage.queue.options.connectionString!);
  function memberId(_silo: string, _issuer: string, subject: string)
  {
    return Promise.resolve(subject);
  }
  const chat = { ...options, feed: { memberId } };
  const app = buildServer(config, { chat });
  const address = await app.listen({ host: '127.0.0.1', port: 0 });
  const realtime = { feed, binding: options.binding, chat };
  const wss = attachWebSocketServer(app.server, app.log, config, realtime);
  try {
    for (const sub of ['alice', 'carol']) {
      const session = { sub, orgId: 'org-test', roles: [], authTime: 1790856000, exp: 2000000000 };
      const headers = { origin: 'https://app.example.test',
        cookie: `${config.cookieName}=${encodeSession(config, session)}` };
      const response = await app.inject({ method: Method.Get,
        url: `/api/conversations/${conversationId}/messages`, headers });
      const responseStatusCheck = expect(response.statusCode, response.body);
      responseStatusCheck.toBe(200);
      const responseCheck = expect(response.body);
      responseCheck.not.toMatch(/child_requested|initialJoins|allowanceBoundCents/u);
      const socket = new WebSocket(`${address.replace('http:', 'ws:')}/ws`, { headers });
      const received: string[] = [];
      function receive(raw: Buffer)
      {
        received.push(raw.toString());
      }
      socket.on('message', receive);
      try {
        await once(socket, 'open');
        socket.send(JSON.stringify({ type: SocketCommand.Subscribe, topic: 'conversation',
          conversationId, since: 0 }));
        function ready()
        {
          const frames = received.join('');
          return frames.includes('"type":"ready"');
        }
        await until(ready);
        const receivedJoinCheck = expect(received.join(''));
        receivedJoinCheck.not.toMatch(/child_requested|initialJoins|allowanceBoundCents/u);
      } finally {
        socket.terminate();
      }
      const before = await nats.store.head();
      const payload = { id: `literal-${sub}`, text: '@Assistant' };
      const posted = await app.inject({ method: Method.Post,
        url: `/api/conversations/${conversationId}/messages`,
        headers, payload });
      const postedStatusCheck = expect(posted.statusCode, posted.body);
      postedStatusCheck.toBe(200);
      const logPositionCheck = expect(await nats.store.head());
      logPositionCheck.toBe(before + 1);
    }
  } finally {
    wss.close();
    await app.close();
    await feed.close();
  }
}

async function refusesForeignAndMissingPermission()
{
  const input = await parent();
  const foreign = { ...options, silo: 'foreign' };
  const before = await nats.store.head();
  const otherSiloCheck = expect(requestChild(foreign, 'alice', input));
  await otherSiloCheck.rejects.toThrow();
  const logPositionCheck = expect(await nats.store.head());
  logPositionCheck.toBe(before);
  const data = { assistantId: 'without-permission', ownerId: ChatAccess.Owners,
    kind: ChatAccess.Team,
    payingGroupId: ChatAccess.Payer };
  const assistant = await save('assistant-without-permission', 'assistant.created', data, false);
  const wrongPermission = { ...assistant, data: { ...data, ownerId: 'unknown' } };
  await auth.handler.handle(wrongPermission, options.db);
  const position = await nats.store.head();
  const request = { ...input, assistantId: 'without-permission', participantIds: ['alice'] };
  const permissionCheck = expect(requestChild(options, 'alice', request));
  await permissionCheck.rejects.toThrow();
  const finalPositionCheck = expect(await nats.store.head());
  finalPositionCheck.toBe(position);
}
it('refuses a foreign silo and missing assistant permission', refusesForeignAndMissingPermission);

async function readsParentHistory()
{
  const input = await parent();
  input.participantIds = ['alice'];
  await requestChild(options, 'alice', input);
  await runner.run(conversations);
  await parentReaders(input.conversationId);
}
it('keeps parent HTTP and socket history readable and literal mentions inert', readsParentHistory);
