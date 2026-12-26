/** @file Check reviewed side chat requests after lost replies and interrupted starts. */
import { once } from 'node:events';
import { assert, afterAll, afterEach, beforeAll, expect, it, vi } from 'vitest';
import { WebSocket, WebSocketServer } from 'ws';
import { z } from 'zod';
import * as authz from '@opencrane/authz/members';
import { until } from '@opencrane/authz/testing';
import { activateRequestedChild } from '@opencrane/conversations/children/activation';
import { allocateChildRoot } from '@opencrane/conversations/children/root';
import { recordChildStartFailure } from '@opencrane/conversations/children/failure';
import { chatHistory } from '@opencrane/conversations/commands';
import { conversationUtteranceSchema } from '@opencrane/events-conversations-prose';
import { eventEnvelopeSchema } from '@opencrane/events-envelope';
import { savedEventFields } from '@opencrane/events-envelope/testing';
import { BudgetActor } from '@opencrane/models/budget-actor';
import { createLogger } from '@opencrane/observability';
import { childRequests } from '@opencrane/projections/child-requests';
import { listConversations } from '@opencrane/projections/conversations';
import { conversations } from '@opencrane/projections/conversations';
import { childReviewResponseSchema } from '@opencrane/protocol/child-requests';
import { messageJsonSchema } from '@opencrane/protocol-json';
import { processConversation, assistantSnapshot } from '../../../../src/chat/bridge-conversation.ts';
import { connectBridge } from '../../../../src/chat/bridge.ts';
import { watchChildRequests } from '../../../../src/chat/children/child-recovery.ts';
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
  const responseStatusCheck = expect(response.statusCode, response.body);
  responseStatusCheck.toBe(200);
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
  const responseStatusCheck = expect(response.statusCode, response.body);
  responseStatusCheck.toBe(403);
  const logPositionCheck = expect(await context.nats.store.head());
  logPositionCheck.toBe(before);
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
  const requestStatusCheck = expect((await context.request(conversationId,
    'child-review', payload)).statusCode);
  requestStatusCheck.toBe(403);
  const logPositionCheck = expect(await context.nats.store.head());
  logPositionCheck.toBe(before);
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
  const responseStatusCheck = expect(response.statusCode, response.body);
  responseStatusCheck.toBe(403);
  const logPositionCheck = expect(await context.nats.store.head());
  logPositionCheck.toBe(before);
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
  const logPositionCheck = expect(await context.nats.store.head());
  logPositionCheck.toBe(beforeReview);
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
  const requestStatusCheck = expect((await context.request(input.conversationId,
    'children', start)).statusCode);
  requestStatusCheck.toBe(503);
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
  const responseStatusCheck = expect(response.statusCode, response.body);
  responseStatusCheck.toBe(202);
  const responseReplyCheck = expect(messageJsonSchema.parse(response.json()));
  responseReplyCheck.toEqual({ requestId: input.requestId, state: StartWire.Queued });
  const rows = await chatHistory(context.nats.store, 'test', saved.childConversationId);
  const rowsCheck = expect(rows);
  rowsCheck.toHaveLength(2);
  const rowsSliceCountCheck = expect(rows.slice(0, existing.length));
  rowsSliceCountCheck.toEqual(existing);
  assert.strictEqual(conversationUtteranceSchema.parse(rows[1]!.event.data),
    '@Assistant source canary');
  const beforeRetry = await context.nats.store.head();
  const nowSpy = vi.spyOn(Date, 'now');
  nowSpy.mockReturnValue(Date.now() + 600_001);
  const repeated = await context.request(input.conversationId, 'children', start);
  const repeatedReplyCheck = expect(messageJsonSchema.parse(repeated.json()));
  repeatedReplyCheck.toEqual(response.json());
  vi.restoreAllMocks();
  for (const patch of [{ participantIds: ['alice'] }, { allowanceBoundCents: 999 },
    { assistantId: 'other-helper' }]) {
    const changed = await review({ ...input, ...patch });
    const requestStatusCheck = expect((await context.request(input.conversationId,
      'children', changed)).statusCode);
    requestStatusCheck.toBe(409);
  }
  const otherId = await review({ ...input, requestId: 'other-request' });
  const otherRequest = await context.request(input.conversationId, 'children', otherId);
  const otherRequestReplyCheck = expect(messageJsonSchema.parse(otherRequest.json()));
  otherRequestReplyCheck.toEqual(response.json());
  const status = await context.request(input.conversationId, `children/${input.requestId}`);
  const statusReplyCheck = expect(messageJsonSchema.parse(status.json()));
  statusReplyCheck.toEqual({ requestId: input.requestId, state: StartWire.Queued,
    childConversationId: saved.childConversationId });
  const hidden = await context.request(input.conversationId, `children/${input.requestId}`,
    undefined, 'bob');
  const missing = await context.request(input.conversationId, 'children/guessed', undefined, 'bob');
  const hiddenReplyCheck = expect(messageJsonSchema.parse(hidden.json()));
  hiddenReplyCheck.toEqual(missing.json());
  const statusCheck = expect(status.body);
  statusCheck.not.toContain('canary');
  await context.runner.rebuild(conversations);
  const finalPositionCheck = expect(await context.nats.store.head());
  finalPositionCheck.toBe(beforeRetry);
}
it.each([ChildEvent.Requested, ChatEvent.Created, ChatEvent.Posted])(
  'recovers after %s across restart, expiry, changed choices and replay', recovers);

/** Keep the failure listener only until the bridge accepts a peer, like Node's once helper. */
function firstConnection(server: WebSocketServer): Promise<WebSocket>
{
  const peer = Promise.withResolvers<WebSocket>();

  function connected(socket: WebSocket)
  {
    server.off('error', failed);
    peer.resolve(socket);
  }

  function failed(error: Error)
  {
    server.off('connection', connected);
    peer.reject(error);
  }

  server.once('connection', connected);
  server.once('error', failed);
  return peer.promise;
}

async function holdsWork(retry: boolean, allocate: boolean)
{
  const input = await context.parent();
  const start = await review(input);
  const starts = await Promise.all([context.request(input.conversationId, 'children', start),
    context.request(input.conversationId, 'children', start)]);
  for (const response of starts) {
    const responseStatusCheck = expect(response.statusCode, response.body);
    responseStatusCheck.toBe(425);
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
    const responseStatusCheck = expect(response.statusCode, response.body);
    responseStatusCheck.toBe(202);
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
    const actorStateRootsCheck = expect(actor.state.roots);
    actorStateRootsCheck.toEqual([]);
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
    await processConversation(context.options, context.tokens, child, assistant,
      new Set(), connection);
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
    const logPositionCheck = expect(await context.nats.store.head());
    logPositionCheck.toBe(before);
    const stringifyReceivedCheck = expect(JSON.stringify(received));
    stringifyReceivedCheck.not.toContain('token');
    const tokensCheck = expect(tokens);
    tokensCheck.not.toHaveBeenCalled();
    const reservationsCheck = expect(actor.state.reservations);
    reservationsCheck.toEqual([]);
    const dispatchesCheck = expect(actor.state.dispatches);
    dispatchesCheck.toEqual([]);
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
  const requestStatusCheck = expect((await context.request(conversationId,
    'child-review', payload)).statusCode);
  requestStatusCheck.toBe(503);
  const startStatusCheck = expect((await context.request(conversationId,
    'children', start)).statusCode);
  startStatusCheck.toBe(503);
  const logPositionCheck = expect(await context.nats.store.head());
  logPositionCheck.toBe(before);
}
it('returns a retryable outage when assistant permission cannot be checked',
  retriesPermissionOutage);
