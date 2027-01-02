/** @file Check reviewed side chat requests after lost replies and interrupted starts. */
import { once } from 'node:events';
import { assert, afterAll, afterEach, beforeAll, expect, it, vi } from 'vitest';
import { WebSocket, WebSocketServer } from 'ws';
import { z } from 'zod';
import * as authz from '@opencrane/authz/members';
import { until } from '@opencrane/authz-fixture';
import { activateRequestedChild } from '@opencrane/conversations-children-requests/activation';
import { allocateChildRoot } from '@opencrane/conversations-children-requests/root';
import { recordChildStartFailure } from '@opencrane/conversations-children-requests/failure';
import { chatHistory } from '@opencrane/conversations-writes';
import { conversationUtteranceSchema } from '@opencrane/events-conversations-prose';
import { eventEnvelopeSchema } from '@opencrane/events-envelope';
import { savedEventFields } from '@opencrane/events-envelope/testing';
import { BudgetActor } from '@opencrane/budgets-actor';
import { createLogger } from '@opencrane/observability';
import { childRequests } from '@opencrane/projections-conversations-children';
import { listConversations } from '@opencrane/projections-conversations-feed/reading';
import { conversations } from '@opencrane/projections-conversations-feed';
import { childReviewResponseSchema } from '@opencrane/protocol-conversations-children';
import { messageJsonSchema } from '@opencrane/protocol-json';
import { processConversation, assistantSnapshot } from '../../../../src/chat/turns/bridge-conversation.ts';
import { connectBridge } from '../../../../src/chat/bridge.ts';
import { watchChildRequests } from '../../../../src/chat/children/child-recovery.ts';
import { firstConnection } from '../../../support/sockets/first-connection.ts';
import { summonFixture } from '../../../support/conversations/sessions/child-summon.ts';
import { shortDuplicateWindowFixture, waitForDuplicateWindow }
  from '../../../support/process/events/duplicate-window.ts';
import {
  ChatEvent, Person, Mode, Reply, ChildEvent, ChatAccess, ChildFailure,
  StartWire,
} from '../wire-examples.ts';
import { StartCase } from './request-cases.ts';

const eventSchema = eventEnvelopeSchema(savedEventFields);
let context: Awaited<ReturnType<typeof summonFixture>>;
async function initialise()
{
  context = await summonFixture();
}
async function close()
{
  await context?.close();
}
beforeAll(initialise, 60_000);
afterAll(close);
afterEach(vi.restoreAllMocks);
async function review(input: Awaited<ReturnType<typeof context.parent>>)
{
  const { conversationId, ...payload } = input;
  const response = await context.request(conversationId, 'child-review', payload);
  expect(response.statusCode, response.body).toBe(200);
  const reviewed = childReviewResponseSchema.parse(response.json());
  return { requestId: input.requestId, sourceMessageId: input.sourceMessageId,
    review: reviewed.review };
}
async function refusesReview(mode: string, author: string)
{
  const input = await context.parent(mode, author);
  const { conversationId, ...payload } = input;
  const before = await context.nats.store.head();
  const response = await context.request(conversationId, 'child-review', payload);
  expect(response.statusCode, response.body).toBe(403);
  expect(await context.nats.store.head()).toBe(before);
}
it.each([[ChatAccess.Group, 'bob'], [StartWire.Direct, 'alice'], [Mode.AgentSession, 'alice']])(
  'refuses %s parent or %s source without saving', refusesReview);
async function refusesInvalidReview(kind: string)
{
  const input = await context.parent();
  if (kind === StartCase.Closed) {
    await context.append(`participation-${input.conversationId}`, ChatEvent.Closed,
      { conversationId: input.conversationId, closedBy: 'alice' }, false);
  }
  if (kind === StartCase.BeforeJoin) {
    await context.append(`participation-${input.conversationId}`, ChatEvent.ParticipantRemoved,
      { conversationId: input.conversationId, participantId: 'alice', removedBy: 'bob' });
    await context.append(`participation-${input.conversationId}`, ChatEvent.ParticipantAdded,
      { conversationId: input.conversationId, participantId: 'alice', addedBy: 'bob' });
  }
  if (kind === StartCase.Source)
    input.sourceMessageId = 'guessed';
  if (kind === StartCase.Parent)
    input.conversationId = 'guessed';
  if (kind === StartCase.Assistant)
    input.assistantId = 'guessed';
  if (kind === StartCase.Audience)
    input.participantIds.push('guessed');
  const { conversationId, ...payload } = input;
  const before = await context.nats.store.head();
  expect((await context.request(conversationId,
    'child-review', payload)).statusCode).toBe(403);
  expect(await context.nats.store.head()).toBe(before);
}
it.each([StartCase.Closed, StartCase.BeforeJoin, StartCase.Source, StartCase.Parent,
  StartCase.Assistant, StartCase.Audience])(
  'refuses invalid %s review', refusesInvalidReview);
async function refusesSignedReview(kind: string)
{
  const input = await context.parent();
  const start = await review(input);
  const before = await context.nats.store.head();
  if (kind === StartCase.Tampered)
    start.review += 'x';
  if (kind === StartCase.Expired) {
    const nowSpy = vi.spyOn(Date, 'now');
    nowSpy.mockReturnValue(Date.now() + 600_001);
  }
  const member = kind === StartCase.OtherMember ? Person.Bob : Person.Alice;
  const response = await context.request(input.conversationId, 'children', start, member);
  expect(response.statusCode, response.body).toBe(403);
  expect(await context.nats.store.head()).toBe(before);
}
it.each([StartCase.Tampered, StartCase.Expired, StartCase.OtherMember])('refuses %s signed review',
  refusesSignedReview);
async function recovers(stage: string)
{
  if (stage !== ChatEvent.Posted) {
    await recoversWithContext(stage);
    return;
  }
  const previous = context;
  const nats = await shortDuplicateWindowFixture();
  context = await summonFixture(nats);
  try {
    await recoversWithContext(stage);
  } finally {
    vi.restoreAllMocks();
    await context.close();
    context = previous;
  }
}
async function recoversWithContext(stage: string)
{
  const input = await context.parent();
  const beforeReview = await context.nats.store.head();
  const start = await review(input);
  expect(await context.nats.store.head()).toBe(beforeReview);
  const original = context.nats.store.append.bind(context.nats.store);
  async function loseReply(command: Parameters<typeof original>[0])
  {
    const result = await original(command);
    const event = eventSchema.parse(command.event);
    if (event.type === ChatEvent.Created) {
      await context.auth.handler.handle(event, context.db);
    }
    if (event.type === stage)
      throw new Error('Lost reply');
    return result;
  }
  const appendSpy = vi.spyOn(context.nats.store, 'append');
  const spy = appendSpy.mockImplementation(loseReply);
  expect((await context.request(input.conversationId,
    'children', start)).statusCode).toBe(503);
  spy.mockRestore();
  const saved = await context.intent(input.conversationId);
  const existing = await chatHistory(context.nats.store, 'test', saved.childConversationId);
  await context.restart();
  if (stage === ChatEvent.Posted)
    await waitForDuplicateWindow(context.nats);
  let response = await context.request(input.conversationId, 'children', start);
  if (response.statusCode === 425) {
    const rows = await chatHistory(context.nats.store, 'test', saved.childConversationId);
    await context.auth.handler.handle(rows[0]!.event, context.db);
    response = await context.request(input.conversationId, 'children', start);
  }
  expect(response.statusCode, response.body).toBe(202);
  const responseReplyCheck = expect(messageJsonSchema.parse(response.json()));
  responseReplyCheck.toEqual({ requestId: input.requestId, state: StartWire.Queued });
  const rows = await chatHistory(context.nats.store, 'test', saved.childConversationId);
  expect(rows).toHaveLength(2);
  expect(rows.slice(0, existing.length)).toEqual(existing);
  assert.strictEqual(conversationUtteranceSchema.parse(rows[1]!.event.data),
    '@Assistant source canary');
  const beforeRetry = await context.nats.store.head();
  const nowSpy = vi.spyOn(Date, 'now');
  nowSpy.mockReturnValue(Date.now() + 600_001);
  const repeated = await context.request(input.conversationId, 'children', start);
  expect(messageJsonSchema.parse(repeated.json())).toEqual(response.json());
  vi.restoreAllMocks();
  for (const patch of [{ participantIds: ['alice'] }, { allowanceBoundCents: 999 },
    { assistantId: 'other-helper' }]) {
    const changed = await review({ ...input, ...patch });
    expect((await context.request(input.conversationId,
      'children', changed)).statusCode).toBe(409);
  }
  const otherId = await review({ ...input, requestId: 'other-request' });
  const otherRequest = await context.request(input.conversationId, 'children', otherId);
  expect(messageJsonSchema.parse(otherRequest.json())).toEqual(response.json());
  const status = await context.request(input.conversationId, `children/${input.requestId}`);
  const statusReplyCheck = expect(messageJsonSchema.parse(status.json()));
  statusReplyCheck.toEqual({ requestId: input.requestId, state: StartWire.Queued,
    childConversationId: saved.childConversationId });
  const hidden = await context.request(input.conversationId, `children/${input.requestId}`,
    undefined, 'bob');
  const missing = await context.request(input.conversationId, 'children/guessed', undefined, 'bob');
  expect(messageJsonSchema.parse(hidden.json())).toEqual(missing.json());
  expect(status.body).not.toContain('canary');
  await context.runner.rebuild(conversations);
  expect(await context.nats.store.head()).toBe(beforeRetry);
}
it.each([ChildEvent.Requested, ChatEvent.Created, ChatEvent.Posted])(
  'recovers after %s across restart, expiry, changed choices and replay', recovers);

async function holdsWork(retry: boolean, allocate: boolean)
{
  const input = await context.parent();
  const start = await review(input);
  const starts = await Promise.all([context.request(input.conversationId, 'children', start),
    context.request(input.conversationId, 'children', start)]);
  for (const response of starts) {
    expect(response.statusCode, response.body).toBe(425);
  }
  const saved = await context.intent(input.conversationId);
  const rows = await chatHistory(context.nats.store, 'test', saved.childConversationId);
  await context.auth.handler.handle(rows[0]!.event, context.db);
  if (retry) {
    const parent = await chatHistory(context.nats.store, 'test', input.conversationId);
    const intent = parent.at(-1)!.event;
    await recordChildStartFailure(context.options, intent.id, saved, 'first_input',
      ChildFailure.AccessRefused);
    const failed = await chatHistory(context.nats.store, 'test', input.conversationId);
    const payload = { retryId: 'held-retry', failureEventId: failed.at(-1)!.event.id };
    const response = await context.request(input.conversationId,
      `children/${input.requestId}/retry`, payload);
    expect(response.statusCode, response.body).toBe(202);
  }
  await context.restart();
  await context.runner.initialise(childRequests);
  await context.runner.run(childRequests);
  const stop = new AbortController();
  const options = { ...context.options, db: context.db };
  const recovering = watchChildRequests(options, createLogger('recovery-hold'), stop.signal);
  async function inputSaved()
  {
    const savedRows = await chatHistory(context.nats.store, 'test', saved.childConversationId);
    return savedRows.length === 3;
  }
  try {
    await until(inputSaved);
  } finally {
    stop.abort();
    await recovering;
  }
  const activationInput = { ...input, payingGroupId: saved.payingGroupId };
  const attempt = retry ? 2 : 1;
  await activateRequestedChild(context.options, 'alice', activationInput, attempt);
  await context.runner.run(conversations);
  const listed = await listConversations(context.db, 'test', 'alice');
  function matches(row: typeof listed[number])
  {
    return row.conversationId === saved.childConversationId;
  }
  const child = listed.find(matches)!;
  if (child.mode !== Mode.AgentSession)
    throw new Error('Expected child');
  const computer = { computerId: 'computer', assistantId: 'helper', generation: 1, podUid: 'test' };
  const ready = await context.append('computer-helper', 'computer.ready', computer, false);
  for (const [granteeKind, granteeId] of [[ChatAccess.Member, 'alice'], ['assistant', 'helper']]) {
    await context.append(authz.grantStream(StartWire.Model, 'gpt-6.1-sol'), 'grant.given',
      { resourceType: StartWire.Model, resourceId: 'gpt-6.1-sol', granteeKind, granteeId,
        grantedBy: 'alice' });
  }
  const actor = new BudgetActor(context.nats.store, 'test');
  await actor.start(10_000, 10_000, ChatAccess.Payer);
  const selected = { computerId: 'computer', generation: 1, threadId: 'thread',
    model: 'gpt-6.1-sol' };
  if (allocate) {
    await allocateChildRoot(context.options, actor, 'alice', activationInput, attempt, selected);
  } else {
    expect(actor.state.roots).toEqual([]);
  }
  const before = await context.nats.store.head();
  const tokens = vi.spyOn(context.tokens, 'turn');
  function connection(): Promise<never>
  {
    return Promise.reject(new Error('Must not deliver'));
  }
  for (const type of ['computer.ready', 'computer.suspended']) {
    const lifecycle = [{ sequence: before, event: { ...ready, type } }];
    const assistant = assistantSnapshot(lifecycle, ChatAccess.Team, 'test');
    const delivery = { refused: new Set<string>(), connection };
    await processConversation(context.options, context.tokens, child, assistant, delivery);
  }
  const server = new WebSocketServer({ host: '127.0.0.1', port: 0 });
  await once(server, 'listening');
  const address = server.address();
  if (!address || typeof address === 'string')
    throw new Error('Expected port');
  const peerPromise = firstConnection(server);
  const bridge = await connectBridge(context.options, { computerId: 'computer',
    assistantId: 'helper',
    url: `ws://127.0.0.1:${address.port}`, bearer: 'test' }, context.tokens);
  const peer = await peerPromise;
  const received: z.output<typeof messageJsonSchema>[] = [];
  function receive(bytes: Buffer)
  {
    const message = messageJsonSchema.parse(JSON.parse(bytes.toString()));
    received.push(message);
  }
  if (!(peer instanceof WebSocket))
    throw new Error('Expected socket');
  peer.on('message', receive);
  try {
    const report = { sequence: 1, previousSequence: 0, type: ChatEvent.TurnStarted,
      assistantId: 'helper', conversationId: saved.childConversationId, turnId: saved.firstInputId,
      requesterId: 'alice', executionMode: Mode.Restricted, sharingClass: StartWire.SharedOnly,
        threadId: 'thread' };
    peer.send(JSON.stringify(report));
    const acknowledgement = z.object({ type: z.literal(StartWire.Acknowledged) });
    function isAck(frame: (typeof received)[number])
    {
      return acknowledgement.safeParse(frame).success;
    }
    function finished()
    {
      return bridge.rejection !== undefined || received.some(isAck);
    }
    await until(finished);
    await bridge.settled();
    expect(await context.nats.store.head()).toBe(before);
    expect(JSON.stringify(received)).not.toContain('token');
    expect(tokens).not.toHaveBeenCalled();
    expect(actor.state.reservations).toEqual([]);
    expect(actor.state.dispatches).toEqual([]);
  } finally {
    bridge.socket.terminate();
    for (const client of server.clients) client.terminate();
    server.close();
  }
}
it.each([[false, false], [true, false], [false, true], [true, true]])(
  'holds delivery, resume, admission and tokens with retry=%s allocation=%s', holdsWork);

async function retriesPermissionOutage()
{
  const input = await context.parent();
  const start = await review(input);
  const original = authz.memberAuthorisation;
  function unavailable()
  {
    const result = { allowed: false as const, status: Reply.Unavailable,
      error: new Error('Authorisation check unavailable') };
    return Promise.resolve(result);
  }
  function withOutage(...args: Parameters<typeof original>)
  {
    return { ...original(...args), actsFor: unavailable };
  }
  const memberAuthorisationSpy = vi.spyOn(authz, 'memberAuthorisation');
  memberAuthorisationSpy.mockImplementation(withOutage);
  const { conversationId, ...payload } = input;
  const before = await context.nats.store.head();
  expect((await context.request(conversationId,
    'child-review', payload)).statusCode).toBe(503);
  expect((await context.request(conversationId,
    'children', start)).statusCode).toBe(503);
  expect(await context.nats.store.head()).toBe(before);
}
it('returns a retryable outage when assistant permission cannot be checked',
  retriesPermissionOutage);
