import * as crypto from 'node:crypto';
import { createHmac } from 'node:crypto';
import { Duplex, PassThrough } from 'node:stream';
import { afterEach, expect, it, vi } from 'vitest';
import { WebSocket } from 'ws';
import { z } from 'zod';
import { until } from '@opencrane/authz/testing';
import * as access from '@opencrane/conversations/access';
import { encodeSession } from '@opencrane/auth/session';
import { computerSummary } from '@opencrane/auth/computer-summary';
import { createEventStore } from '@opencrane/event-store/jetstream';
import type { AppendCommand, StoredEvent } from '@opencrane/event-store/contract';
import { auditTrail, readAudit } from '@opencrane/projections/audit';
import { viewAccess } from '@opencrane/computers-viewing/access';
import { parseEventByType } from '@opencrane/events/parse';
import { grantStream } from '@opencrane/authz/members';
import { liveViewAdmissionSchema } from '@opencrane/protocol-computers-viewing';
import { auditResponseSchema } from '@opencrane/protocol-record-history';
import { nextBinaryMessage, recordLeaseNotices } from '../../support/viewing/viewer-messages.ts';
import { socketClose } from '../../support/sockets/socket-close.ts';
import { buildServer, buildProductionServer } from '../../../src/server.ts';
import { viewFixture } from '../../support/viewing/view-fixture.ts';
import { takeoverProbe } from '../../support/desktop/takeover-probe.ts';
import {
  chatSubject, computerSubject, controlRequested, controlTimeout, ControlPhase, TakeoverRecord,
} from './examples.ts';

/** Keep wire examples independent of the code that grants control and records refusals. */
const accountExamples = {
  Author: 'alice',
  Reader: 'bob',
  Organisation: 'org-test',
  Human: 'human',
  Person: 'person',
  Member: 'member',
} as const;

const chatExamples = {
  Original: 'chat',
  Text: 'text',
  Session: 'agent_session',
  Direct: 'direct',
  Group: 'group',
} as const;

const scopeExamples = { Current: 'this_conversation', Other: 'other_work' } as const;
const controlExamples = {
  None: 'none',
  Refused: 'refused',
  NotApplicable: 'not_applicable',
  Conflict: 'conflict',
  Unavailable: 'unavailable',
} as const;

const refusalExamples = {
  Access: 'access_refused',
  Requester: 'requester_only',
  Conflict: 'control_conflict',
} as const;

const auditExamples = {
  Requester: 'Only the requester may take control',
  Conflict: 'Control request conflicts with saved state',
} as const;

const methodExamples = { Get: 'GET', Post: 'POST' } as const;
const authorSubject = 'member-alice';
const desktopResource = 'shared_desktop';
const refusalRecord = 'takeover.refused';
const appendExamples = { Saved: 'appended', Conflict: 'conflict' } as const;

/** Keep private references optional so the tests can check precisely who can see them. */
const statusReply = z.strictObject({
  status: z.string(),
  controlPosition: z.number(),
  reason: z.string(),
  scope: z.string(),
  eligibleActions: z.array(z.string()),
  commandId: z.optional(z.string()),
  affectedTurnIds: z.optional(z.array(z.string())),
  csrf: z.string(),
  serverTime: z.optional(z.string()),
});

/** Compare command replies independently of the route that returns them. */
const commandReply = z.union([
  z.strictObject({ status: z.string(), controlPosition: z.number(), commandId: z.string() }),
  z.strictObject({ status: z.string(), reason: z.optional(z.string()) }),
]);

let fixture: Awaited<ReturnType<typeof viewFixture>>;
let app: ReturnType<typeof buildServer>;
let body: { commandId: string; requesterEventId: string; generation: number };
let desktopCalls = 0;
vi.mock('node:crypto', { spy: true });

const cookies = new Map<string, string>();
function noDesktop(): Promise<never>
{
  desktopCalls++;
  return Promise.reject(new Error('No desktop expected'));
}
async function cleanup()
{
  vi.restoreAllMocks();
  await app?.close();
  await fixture?.close();
}
afterEach(cleanup);
async function setup(requestsEnabled = true, open: Parameters<typeof viewFixture>[0] = noDesktop)
{
  fixture = await viewFixture(open);
  desktopCalls = 0;
  cookies.clear();
  const chat = { ...fixture, store: fixture.nats.store, silo: 'test' };
  const liveView = { ...chat, open };
  const options = { chat, liveView, audit: chat, takeoverRequestsEnabled: requestsEnabled };
  app = buildServer(fixture.config, options);
  const message = await fixture.append(chatSubject, 'message.posted', {
    conversationId: 'chat', authorId: 'alice', authorKind: accountExamples.Human,
    utterance: 'Saved conversation prose', contentType: chatExamples.Text,
  });
  await fixture.append(grantStream(desktopResource, 'desktop'), 'grant.given', {
    resourceType: desktopResource, resourceId: 'desktop', granteeId: 'alice',
    granteeKind: accountExamples.Member, grantedBy: 'owner',
  }, true);
  body = { commandId: 'control-one', requesterEventId: message.id, generation: 1 };
  // Keep response checks independent of CPU delays during short access checks.
  const steadyClock = vi.spyOn(performance, 'now');
  steadyClock.mockReturnValue(performance.now());
}
function headers(member: string = accountExamples.Author,
  conversation: string = chatExamples.Original, orgId: string = accountExamples.Organisation)
{
  const config = fixture.config;
  const session = { sub: member, orgId, roles: [], authTime: 1,
    exp: Math.floor(Date.now() / 1000) + 300 };
  const key = JSON.stringify([member, orgId]);
  let cookie = cookies.get(key);
  if (!cookie) {
    cookie = `${config.cookieName}=${encodeSession(config, session)}`;
    cookies.set(key, cookie);
  }
  const hmac = createHmac('sha256', config.cookieSecret);
  hmac.update(JSON.stringify(['takeover', cookie, conversation]));
  return { cookie, origin: new URL(config.redirectUri).origin, 'x-csrf-token': hmac.digest('hex') };
}

/** Permit the extra field used to check strict request validation. */
type SubmittedRequest = typeof body & { extra?: boolean };

function post(payload: SubmittedRequest = body,
  member: string = accountExamples.Author, conversation: string = chatExamples.Original)
{
  const request = { method: methodExamples.Post, url: `/api/conversations/${conversation}/takeover`,
    headers: headers(member, conversation), payload: JSON.stringify(payload) };
  return app.inject({ ...request, headers: { ...request.headers, 'content-type': 'application/json' } });
}
async function disabledRequests()
{
  await setup(false);
  const before = await fixture.nats.store.head();
  const response = await post();
  const disabledCode = expect(response.statusCode);
  disabledCode.toBe(503);
  const unchangedHead = expect(await fixture.nats.store.head());
  unchangedHead.toBe(before);
  const disabledDesktopCalls = expect(desktopCalls);
  disabledDesktopCalls.toBe(0);
}
it('keeps HTTP requests switched off without saving intent', disabledRequests);
function get(member: string = accountExamples.Author,
  conversation: string = chatExamples.Original, server = app)
{
  const request = { url: `/api/conversations/${conversation}/takeover`,
    headers: headers(member, conversation) };
  return server.inject(request);
}
async function participant()
{
  await fixture.append('participation-chat', 'participant.added', {
    conversationId: 'chat', participantId: 'bob', addedBy: 'alice',
  }, true);
}
async function checksHttpGuards()
{
  await setup();
  const before = await fixture.nats.store.head();
  const url = '/api/conversations/chat/takeover';
  const valid = headers();
  const cases = [
    { headers: { ...valid, cookie: '' }, payload: '{', code: 401 },
    { headers: { cookie: valid.cookie, 'x-csrf-token': valid['x-csrf-token'] },
      payload: '{', code: 403 },
    { headers: { ...valid, 'x-csrf-token': 'wrong' }, payload: body, code: 403 },
    { headers: headers('alice', 'other'), payload: body, code: 403 },
    { headers: headers('alice', 'chat', 'foreign'), payload: body, code: 403 },
    { headers: valid, payload: { ...body, extra: true }, code: 400 },
    { headers: valid, payload: '{', code: 400 },
  ];
  for (const entry of cases) {
    const request = { method: methodExamples.Post, url,
      headers: { ...entry.headers, 'content-type': 'application/json' }, payload: entry.payload };
    const guardCode = expect((await app.inject(request)).statusCode);
    guardCode.toBe(entry.code);
  }
  const unchangedHead = expect(await fixture.nats.store.head());
  unchangedHead.toBe(before);
  const validCode = expect((await post()).statusCode);
  validCode.toBe(202);
}
it('checks session, Origin and chat-bound CSRF before strict JSON and intent', checksHttpGuards);
async function readsEligibility()
{
  await setup();
  await participant();
  const before = await fixture.nats.store.head();
  const alice = await get();
  const authorCode = expect(alice.statusCode);
  authorCode.toBe(200);
  const authorStatus = expect(statusReply.parse(alice.json()));
  authorStatus.toMatchObject({
    status: controlExamples.None, controlPosition: 0, reason: controlExamples.None,
    scope: scopeExamples.Current, eligibleActions: ['request'], csrf: headers()['x-csrf-token'] });
  const readerResponse = await get('bob');
  const otherReaderStatus = expect(statusReply.parse(readerResponse.json()));
  otherReaderStatus.toMatchObject({ eligibleActions: [] });
  const disabledResponse = await get('alice', 'chat', fixture.app);
  const disabledStatus = expect(statusReply.parse(disabledResponse.json()));
  disabledStatus.toMatchObject({ eligibleActions: [] });
  const readHead = expect(await fixture.nats.store.head());
  readHead.toBe(before);
  const readDesktopCalls = expect(desktopCalls);
  readDesktopCalls.toBe(0);
  const refused = await post(body, 'bob');
  const refusalCode = expect(refused.statusCode);
  refusalCode.toBe(403);
  const refusalBody = expect(commandReply.parse(refused.json()));
  refusalBody.toEqual({ status: controlExamples.Refused, reason: refusalExamples.Requester });
  const computerHead = expect(await fixture.nats.store.head(computerSubject));
  computerHead.toBeLessThan(before);
  await fixture.append('participation-chat', 'conversation.closed', {
    conversationId: 'chat', closedBy: 'alice',
  });
  const closedResponse = await get();
  const closedStatus = expect(statusReply.parse(closedResponse.json()));
  closedStatus.toMatchObject({ eligibleActions: [] });
}
it('offers request only to the latest human author when requests are enabled', readsEligibility);
async function retriesAndLostReplies()
{
  await setup();
  await participant();
  const first = await post();
  const initialCode = expect(first.statusCode);
  initialCode.toBe(202);
  const before = await fixture.nats.store.head();
  const repeatedResponse = await post();
  const repeatedReply = expect(commandReply.parse(repeatedResponse.json()));
  repeatedReply.toEqual(commandReply.parse(first.json()));
  const retryHead = expect(await fixture.nats.store.head());
  retryHead.toBe(before);
  for (const changed of [{ ...body, commandId: 'second-tab' },
    { ...body, requesterEventId: 'changed' }, { ...body, generation: 2 }]) {
    const differentBinding = expect((await post(changed)).statusCode);
    differentBinding.toBe(409);
  }
  const recoveredResponse = await post();
  const recoveredReply = expect(commandReply.parse(recoveredResponse.json()));
  recoveredReply.toEqual(commandReply.parse(first.json()));
  const requesterResponse = await get();
  const requesterStatus = expect(statusReply.parse(requesterResponse.json()));
  requesterStatus.toMatchObject({ status: ControlPhase.Requested, commandId: body.commandId,
    affectedTurnIds: [], eligibleActions: [] });
  const bobResponse = await get('bob');
  const bob = statusReply.parse(bobResponse.json());
  const privateCommand = expect(bob['commandId']);
  privateCommand.toBeUndefined();
  const privateTurns = expect(bob['affectedTurnIds']);
  privateTurns.toBeUndefined();
  const outsiderCode = expect((await get('outsider')).statusCode);
  outsiderCode.toBe(403);
  await fixture.append(chatSubject, 'message.posted', {
    conversationId: 'chat', authorId: 'alice', authorKind: accountExamples.Human,
    utterance: 'Saved conversation prose', contentType: chatExamples.Text,
  });
  const staleRequest = expect((await post()).statusCode);
  staleRequest.toBe(409);
}
it('recovers lost replies, hides private references and rejects changed retry bindings',
  retriesAndLostReplies);
async function checksStateBeforeSaving()
{
  await setup();
  const before = await fixture.nats.store.head();
  const wrongGeneration = expect((await post({ ...body, generation: 2 })).statusCode);
  wrongGeneration.toBe(409);
  body = { ...body, commandId: 'fresh-attempt' };
  const hidden = await get('outsider');
  const outsiderCode = expect(hidden.statusCode);
  outsiderCode.toBe(403);
  await fixture.append(computerSubject, 'computer.suspended', {
    assistantId: 'assistant', computerId: 'desktop',
  });
  const suspended = await fixture.nats.store.head();
  const suspendedRequest = expect((await post()).statusCode);
  suspendedRequest.toBe(503);
  const suspendedResponse = await get();
  const suspendedActions = expect(statusReply.parse(suspendedResponse.json()));
  suspendedActions.toMatchObject({ eligibleActions: [] });
  const suspendedHead = expect(await fixture.nats.store.head());
  suspendedHead.toBe(suspended);
  const hiddenReply = expect((await get('outsider')).body);
  hiddenReply.toBe(hidden.body);
  const suspensionPosition = expect(suspended);
  suspensionPosition.toBeGreaterThan(before);
  await fixture.append(computerSubject, 'computer.ready', {
    assistantId: 'assistant', computerId: 'desktop', generation: 1,
  });
  const restoredRequest = expect((await post()).statusCode);
  restoredRequest.toBe(503);
  const restoredResponse = await get();
  const restoredActions = expect(statusReply.parse(restoredResponse.json()));
  restoredActions.toMatchObject({ eligibleActions: [] });
}
it('rejects stale generations and unavailable computers without intent', checksStateBeforeSaving);
async function removedMember()
{
  await setup();
  await fixture.append(authorSubject, 'member.removed', { memberId: 'alice', removedBy: 'owner' });
  await fixture.append(authorSubject, 'member.invited', { memberId: 'alice',
    invitationId: 'again', email: 'a@example.test', role: accountExamples.Member, invitedBy: 'owner' });
  const deniedResponse = await post();
  const deniedRequest = expect(commandReply.parse(deniedResponse.json()));
  deniedRequest.toEqual({ status: controlExamples.Refused, reason: refusalExamples.Access });
  const response = await get();
  const deniedCode = expect(response.statusCode);
  deniedCode.toBe(403);
  const deniedReply = expect(commandReply.parse(response.json()));
  deniedReply.toEqual({ status: controlExamples.Refused, reason: refusalExamples.Access });
}
it('refuses removed then reinvited members without control fields', removedMember);
async function otherChat()
{
  await fixture.append('conversation-other', 'conversation.created', {
    conversationId: 'other', assistantId: 'assistant', createdBy: 'alice', mode: chatExamples.Session,
  }, true);
  const message = await fixture.append('conversation-other', 'message.posted', {
    conversationId: 'other', authorId: 'alice', authorKind: accountExamples.Human,
    utterance: 'Saved conversation prose', contentType: chatExamples.Text,
  });
  return { ...body, commandId: 'other-command', requesterEventId: message.id };
}
async function competingRequests(sameCommand: boolean)
{
  await setup();
  const other = await otherChat();
  if (sameCommand)
    other.commandId = body.commandId;
  const append = fixture.nats.store.append.bind(fixture.nats.store);
  const both = Promise.withResolvers<void>();
  let arrivals = 0;
  async function together(command: AppendCommand)
  {
    arrivals++;
    if (arrivals === 2)
      both.resolve();
    await both.promise;
    return append(command);
  }
  const concurrentWrites = vi.spyOn(fixture.nats.store, 'append');
  concurrentWrites.mockImplementation(together);
  const responses = await Promise.all([post(), post(other, 'alice', 'other')]);
  function code(response: typeof responses[number])
  {
    return response.statusCode;
  }
  const codes = responses.map(code);
  const sortedCodes = expect(codes.sort());
  sortedCodes.toEqual([202, 409]);
  let intents = 0;
  for await (const row of fixture.nats.store.readStream(computerSubject)) {
    if (row.event.type === TakeoverRecord.Requested)
      intents++;
  }
  const requestCount = expect(intents);
  requestCount.toBe(1);
  const retry = responses[0].statusCode === 202 ? await post() : await post(other, 'alice', 'other');
  const retryCode = expect(retry.statusCode);
  retryCode.toBe(202);
}
it.each([false, true])('saves one intent for competing chats, same command id: %s',
  competingRequests);
async function privateStatusAndRestart()
{
  await setup();
  const other = await otherChat();
  await fixture.append('participation-other', 'participant.added', {
    conversationId: 'other', participantId: 'bob', addedBy: 'alice',
  }, true);
  for (const [conversationId, turnId] of [['chat', body.requesterEventId],
    ['other', other.requesterEventId]] as const) {
    await fixture.append(computerSubject, 'computer.turn_started', {
      assistantId: 'assistant', computerId: 'desktop', conversationId, turnId,
      threadId: conversationId, requesterId: 'alice', task: 'chat_turn',
    });
  }
  const hidden = await get('bob');
  const hiddenCode = expect(hidden.statusCode);
  hiddenCode.toBe(403);
  const initialCode = expect((await post()).statusCode);
  initialCode.toBe(202);
  const before = await fixture.nats.store.head();
  const first = await get();
  const expected = statusReply.parse(first.json());
  const ownTurnIds = expect(expected['affectedTurnIds']);
  ownTurnIds.toEqual([body.requesterEventId]);
  const readOther = await get('bob', 'other');
  const otherConversationStatus = expect(statusReply.parse(readOther.json()));
  otherConversationStatus.toMatchObject({ status: ControlPhase.Requested, scope: scopeExamples.Other });
  const otherTurnId = expect(readOther.body).not;
  otherTurnId.toContain(body.requesterEventId);
  const otherCommandId = expect(readOther.body).not;
  otherCommandId.toContain(body.commandId);
  const hiddenStatus = expect((await get('bob')).body);
  hiddenStatus.toBe(hidden.body);
  const chat = { ...fixture, store: fixture.nats.store, silo: 'test' };
  const second = buildServer(fixture.config, { chat, takeoverRequestsEnabled: true });
  try {
    delete expected['serverTime'];
    for (const server of [app, second]) {
      const response = await get('alice', 'chat', server);
      const actual = statusReply.parse(response.json());
      const cachePolicy = expect(response.headers['cache-control']);
      cachePolicy.toBe('no-store');
      const reportedTime = expect(actual['serverTime']);
      reportedTime.toEqual(expect.any(String));
      delete actual['serverTime'];
      const visibleStatus = expect(actual);
      visibleStatus.toEqual(expected);
    }
  } finally {
    await second.close();
  }
  const readHead = expect(await fixture.nats.store.head());
  readHead.toBe(before);
  const readDesktopCalls = expect(desktopCalls);
  readDesktopCalls.toBe(0);
}
it('returns only own chat turns and stable status across repeated reads and another server',
  privateStatusAndRestart);
const methods = [methodExamples.Get, methodExamples.Post] as const;

async function avoidsConversationReads(method: typeof methods[number])
{
  await setup();
  const read = fixture.nats.store.readStream.bind(fixture.nats.store);
  let checking = false;
  async function* wrapped(...args: Parameters<typeof read>)
  {
    if (args[0] === authorSubject)
      checking = true;
    if (checking && args[0].startsWith('conversation-')) {
      throw new Error('Conversation read inside access check');
    }
    yield* read(...args);
  }
  const streamReads = vi.spyOn(fixture.nats.store, 'readStream');
  streamReads.mockImplementation(wrapped);
  const response = method === methodExamples.Get ? await get() : await post();
  const accessChecked = expect(checking);
  accessChecked.toBe(true);
  const responseCode = expect(response.statusCode, response.body);
  responseCode.toBe(method === methodExamples.Get ? 200 : 202);
}
it.each(methods)('%s loads conversation history before checking access',
  avoidsConversationReads);
async function laterMessageDuringAccess()
{
  await setup();
  const read = fixture.nats.store.readStream.bind(fixture.nats.store);
  let added = false;
  async function* changed(...args: Parameters<typeof read>)
  {
    yield* read(...args);
    if (args[0] !== authorSubject || added)
      return;
    added = true;
    await fixture.append(chatSubject, 'message.posted', {
      conversationId: 'chat', authorId: 'alice', authorKind: accountExamples.Human,
      utterance: 'Saved conversation prose', contentType: chatExamples.Text,
    });
  }
  const streamReads = vi.spyOn(fixture.nats.store, 'readStream');
  streamReads.mockImplementation(changed);
  const changedAccessCode = expect((await post()).statusCode);
  changedAccessCode.toBe(409);
  const messageAdded = expect(added);
  messageAdded.toBe(true);
}
it('rejects a newer human request arriving during the access check', laterMessageDuringAccess);
const ordinaryModes = [chatExamples.Direct, chatExamples.Group] as const;

async function ordinaryChat(mode: typeof ordinaryModes[number])
{
  await setup();
  const details = { conversationId: 'ordinary', mode, createdBy: 'alice',
    participantIds: ['alice', 'bob'] };
  await fixture.append('conversation-ordinary', 'conversation.created', details, true);
  const ordinaryResponse = await get('alice', 'ordinary');
  const ordinaryStatus = expect(statusReply.parse(ordinaryResponse.json()));
  ordinaryStatus.toMatchObject({
    status: controlExamples.NotApplicable, eligibleActions: [], controlPosition: 0,
  });
}
it.each(ordinaryModes)('returns not_applicable for a %s chat', ordinaryChat);
async function revokedDesktop()
{
  await setup();
  await fixture.append(grantStream(desktopResource, 'desktop'), 'grant.revoked', {
    resourceType: desktopResource, resourceId: 'desktop', granteeId: 'alice', revokedBy: 'owner',
  });
  const response = await post();
  const hiddenCode = expect(response.statusCode);
  hiddenCode.toBe(403);
  const hiddenStatus = expect(commandReply.parse(response.json()));
  hiddenStatus.toEqual({ status: controlExamples.Refused, reason: refusalExamples.Access });
}
it('reports a saved desktop access revocation as forbidden', revokedDesktop);
const bindingExamples = { Requester: 'requesterEventId', Generation: 'generation' } as const;
const retryBindings = [bindingExamples.Requester, bindingExamples.Generation] as const;

async function retryAfterStateChanged(field: typeof retryBindings[number])
{
  await setup();
  const initialCode = expect((await post()).statusCode);
  initialCode.toBe(202);
  const changed = { ...body };
  if (field === bindingExamples.Requester) {
    const message = await fixture.append(chatSubject, 'message.posted', {
      conversationId: 'chat', authorId: 'alice', authorKind: accountExamples.Human,
      utterance: 'Saved conversation prose', contentType: chatExamples.Text,
    });
    changed.requesterEventId = message.id;
  } else {
    await fixture.append(computerSubject, 'computer.claimed', {
      assistantId: 'assistant', computerId: 'desktop', sandboxUid: 'sandbox',
      generation: 2, tokenId: 'token:second',
    });
    await fixture.append(computerSubject, 'computer.ready', {
      assistantId: 'assistant', computerId: 'desktop', generation: 2, podUid: 'second',
    });
    changed.generation = 2;
  }
  const changedRequestCode = expect((await post(changed)).statusCode);
  changedRequestCode.toBe(409);
}
it.each(retryBindings)(
  'rejects a changed retry %s even when it matches current state', retryAfterStateChanged);

async function overlappingRetries()
{
  await setup();
  const append = fixture.nats.store.append.bind(fixture.nats.store);
  const both = Promise.withResolvers<void>();
  let arrivals = 0;
  const requestedAt = new Date('2026-01-01T00:00:00.000Z').toISOString();
  async function together(command: AppendCommand)
  {
    arrivals++;
    // Keep both retries byte-for-byte identical so the saved append can answer both.
    const parsed = parseEventByType(command.event);
    if (!parsed.success)
      throw new Error('Expected a valid takeover event');
    parsed.event.time = requestedAt;
    command.event = parsed.event;
    if (arrivals === 2)
      both.resolve();
    await both.promise;
    return append(command);
  }
  const concurrentWrites = vi.spyOn(fixture.nats.store, 'append');
  concurrentWrites.mockImplementation(together);
  const responses = await Promise.all([post(), post()]);
  const arrivalCount = expect(arrivals);
  arrivalCount.toBe(2);
  for (const response of responses) {
    const acceptedCode = expect(response.statusCode);
    acceptedCode.toBe(202);
  }
  const matchingReplies = expect(commandReply.parse(responses[0].json()));
  matchingReplies.toEqual(commandReply.parse(responses[1].json()));
  let intents = 0;
  for await (const row of fixture.nats.store.readStream(computerSubject)) {
    if (row.event.type === TakeoverRecord.Requested)
      intents++;
  }
  const requestCount = expect(intents);
  requestCount.toBe(1);
}
it('returns the same saved command and position for overlapping identical retries',
  overlappingRetries);

const tokenExamples = { Length: 'length', Shape: 'shape', Unequal: 'unequal' } as const;
const firstHexDigit = 'a';
const otherHexDigit = 'b';
const tokenChanges = [tokenExamples.Length, tokenExamples.Shape, tokenExamples.Unequal] as const;

async function csrfBeforeLookup(tokenKind: typeof tokenChanges[number])
{
  await setup();
  const lookup = vi.spyOn(fixture.feed, 'memberId');
  const compare = vi.mocked(crypto.timingSafeEqual);
  compare.mockClear();
  const valid = headers();
  let token = firstHexDigit.repeat(63);
  if (tokenKind === tokenExamples.Shape)
    token = 'z'.repeat(64);
  if (tokenKind === tokenExamples.Unequal) {
    const first = valid['x-csrf-token'][0] === firstHexDigit ? otherHexDigit : firstHexDigit;
    token = first + valid['x-csrf-token'].slice(1);
  }
  const request = { method: methodExamples.Post, url: '/api/conversations/chat/takeover',
    headers: { ...valid, 'x-csrf-token': token }, payload: body };
  const response = await app.inject(request);
  const invalidTokenCode = expect(response.statusCode);
  invalidTokenCode.toBe(403);
  const memberLookup = expect(lookup).not;
  memberLookup.toHaveBeenCalled();
  if (tokenKind === tokenExamples.Unequal) {
    const constantTimeCheck = expect(compare);
    constantTimeCheck.toHaveBeenCalledExactlyOnceWith(
      Buffer.from(token, 'hex'), Buffer.from(valid['x-csrf-token'], 'hex'));
  } else {
    const comparisonSkipped = expect(compare).not;
    comparisonSkipped.toHaveBeenCalled();
  }
}
it.each(tokenChanges)(
  'rejects a CSRF token with wrong %s before member lookup', csrfBeforeLookup);

async function disabledOrdering()
{
  await setup(false);
  const lookup = vi.spyOn(fixture.feed, 'memberId');
  const extraFieldCode = expect((await post({ ...body, extra: true })).statusCode);
  extraFieldCode.toBe(400);
  const disabledCode = expect((await post()).statusCode);
  disabledCode.toBe(503);
  const memberLookup = expect(lookup).not;
  memberLookup.toHaveBeenCalled();
}
it('checks the disabled switch after body validation and before member lookup', disabledOrdering);

async function oneReadCheck()
{
  await setup();
  const check = vi.spyOn(access, 'chatAccess');
  const readCode = expect((await get()).statusCode);
  readCode.toBe(200);
  const accessLookup = expect(check);
  accessLookup.toHaveBeenCalledTimes(1);
}
it('checks GET access exactly once', oneReadCheck);

const terminalPhases = [ControlPhase.Paused, ControlPhase.Failed] as const;

async function terminalStatus(phase: typeof terminalPhases[number])
{
  await setup();
  const acceptedCode = expect((await post()).statusCode);
  acceptedCode.toBe(202);
  const binding = { assistantId: 'assistant', computerId: 'desktop', generation: 1,
    podUid: 'fixture', takeoverId: body.commandId, affectedTurnIds: [] };
  if (phase === ControlPhase.Paused) {
    await fixture.append(computerSubject, TakeoverRecord.Pausing, { ...binding,
      bridgeEpoch: 'bridge', supervisorEpoch: 'supervisor',
      executionProof: 'exited', quietProof: controlExamples.Unavailable });
    await fixture.append(computerSubject, TakeoverRecord.Paused, { ...binding,
      bridgeEpoch: 'bridge', supervisorEpoch: 'supervisor', quietProof: 'complete' });
  } else {
    await fixture.append(computerSubject, TakeoverRecord.Failed, {
      ...binding, reason: controlTimeout });
  }
  const position = await fixture.nats.store.head(computerSubject);
  const response = await get();
  const resultCode = expect(response.statusCode);
  resultCode.toBe(200);
  const reason = phase === ControlPhase.Failed ? controlTimeout : controlRequested;
  const savedStatus = expect(statusReply.parse(response.json()));
  savedStatus.toMatchObject({ status: phase, reason, controlPosition: position,
    scope: scopeExamples.Current, commandId: body.commandId, eligibleActions: [] });
}
it.each(terminalPhases)('returns saved %s status over HTTP', terminalStatus);

async function productionDisabled()
{
  await setup();
  await app.close();
  const chat = { ...fixture, store: fixture.nats.store, silo: 'test' };
  app = buildProductionServer(fixture.config, { chat, takeoverRequestsEnabled: true });
  const disabledCode = expect((await post()).statusCode);
  disabledCode.toBe(503);
}
it('keeps requests disabled in the production route set', productionDisabled);

async function refusalRows()
{
  const rows: StoredEvent[] = [];
  for await (const row of fixture.nats.store.readStream(`view-${body.commandId}`)) {
    rows.push(row);
  }
  return rows;
}
async function computerState()
{
  const state = computerSummary.empty();
  for await (const row of fixture.nats.store.readStream(computerSubject)) {
    computerSummary.add(state, row);
  }
  return state;
}
async function recordsSafeRefusal(controller: boolean)
{
  await setup();
  await participant();
  await fixture.append(computerSubject, 'computer.turn_started', {
    assistantId: 'assistant', computerId: 'desktop', conversationId: 'private-chat',
    turnId: 'private-turn-canary', threadId: 'private-thread', requesterId: 'alice',
    task: 'chat_turn',
  });
  if (controller) {
    const initialCode = expect((await post()).statusCode);
    initialCode.toBe(202);
    body = { ...body, commandId: 'second-tab' };
  }
  const member = controller ? accountExamples.Author : accountExamples.Reader;
  const before = await computerState();
  const accessOptions = { ...fixture, silo: 'test', store: fixture.nats.store };
  const viewer = await viewAccess(accessOptions, 'alice', 'chat');
  const bridge = await takeoverProbe(accessOptions);
  const initialGateCalls = expect(bridge.gate);
  initialGateCalls.toHaveBeenCalledTimes(controller ? 1 : 0);
  bridge.gate.mockClear();
  const position = await fixture.nats.store.head(computerSubject);
  const response = await post(body, member);
  const refusalCode = expect(response.statusCode);
  refusalCode.toBe(controller ? 409 : 403);
  const expected = controller ? { status: controlExamples.Conflict }
    : { status: controlExamples.Refused, reason: refusalExamples.Requester };
  const refusalBody = expect(commandReply.parse(response.json()));
  refusalBody.toEqual(expected);
  const replayedResponse = await post(body, member);
  const retryReply = expect(commandReply.parse(replayedResponse.json()));
  retryReply.toEqual(expected);
  const rows = await refusalRows();
  const refusalCount = expect(rows);
  refusalCount.toHaveLength(1);
  const refusalDetails = expect(rows[0]?.event);
  refusalDetails.toMatchObject({ type: refusalRecord,
    principal: { kind: accountExamples.Human, id: member }, data: { attemptId: body.commandId,
      actorId: member, reason: controller ? refusalExamples.Conflict : refusalExamples.Requester } });
  const inputDigest = expect(rows[0]?.event.data);
  inputDigest.toHaveProperty('inputDigest', expect.stringMatching(/^[a-f0-9]{64}$/u));
  const savedState = expect(await computerState());
  savedState.toEqual(before);
  const viewerAccess = expect(await viewAccess(accessOptions, 'alice', 'chat'));
  viewerAccess.toMatchObject({
    computerId: viewer.computerId,
  });
  const computerHead = expect(await fixture.nats.store.head(computerSubject));
  computerHead.toBe(position);
  const after = await fixture.nats.store.head();
  const statusCode = expect((await get(member)).statusCode);
  statusCode.toBe(200);
  const readHead = expect(await fixture.nats.store.head());
  readHead.toBe(after);
  const readDesktopCalls = expect(desktopCalls);
  readDesktopCalls.toBe(0);
  await bridge.control.send();
  await bridge.control.settled();
  const bridgeMessages = expect(bridge.send).not;
  bridgeMessages.toHaveBeenCalled();
  const bridgeStops = expect(bridge.stopExecution).not;
  bridgeStops.toHaveBeenCalled();
  await fixture.runner.initialise(auditTrail);
  await fixture.runner.run(auditTrail);
  const audit = await readAudit(fixture.db, 'test');
  const recordedRefusal = expect(audit.rows[0]?.records[0]);
  recordedRefusal.toMatchObject({ type: refusalRecord,
    actor: { kind: accountExamples.Person, id: member }, reason: controller
      ? auditExamples.Conflict : auditExamples.Requester });
  await fixture.runner.rebuild(auditTrail);
  const rebuiltAudit = expect(await readAudit(fixture.db, 'test'));
  rebuiltAudit.toEqual(audit);
  const gateAfterReplay = expect(bridge.gate).not;
  gateAfterReplay.toHaveBeenCalled();
  const messagesAfterReplay = expect(bridge.send).not;
  messagesAfterReplay.toHaveBeenCalled();
  const stopsAfterReplay = expect(bridge.stopExecution).not;
  stopsAfterReplay.toHaveBeenCalled();
  const serialised = JSON.stringify([rows, audit.rows[0], commandReply.parse(response.json())]);
  checkRefusalPrivacy(serialised, member);
}

/** Check the saved event, admin record and HTTP reply for private conversation details. */
function checkRefusalPrivacy(serialised: string, member: string)
{
  for (const forbidden of ['private-turn-canary', 'private-thread', 'private-chat',
    'affectedTurnIds', 'computerId', 'podUid', body.requesterEventId,
    headers(member).cookie, 'ciphertext']) {
    const safeResponse = expect(serialised).not;
    safeResponse.toContain(forbidden);
  }
}
it.each([false, true])('records one safe refusal without changing work, controller=%s',
  recordsSafeRefusal);

async function concurrentRefusals()
{
  await setup();
  await participant();
  const append = fixture.nats.store.append.bind(fixture.nats.store);
  const both = Promise.withResolvers<void>();
  let arrivals = 0;
  async function together(command: AppendCommand)
  {
    arrivals++;
    if (arrivals === 2)
      both.resolve();
    await both.promise;
    return append(command);
  }
  const concurrentWrites = vi.spyOn(fixture.nats.store, 'append');
  concurrentWrites.mockImplementation(together);
  const replies = await Promise.all([post(body, 'bob'), post(body, 'bob')]);
  const arrivalCount = expect(arrivals);
  arrivalCount.toBe(2);
  for (const reply of replies) {
    const refusalCode = expect(reply.statusCode);
    refusalCode.toBe(403);
  }
  const refusalCount = expect(await refusalRows());
  refusalCount.toHaveLength(1);
}
it('recovers one refusal for concurrent identical attempts', concurrentRefusals);

const failureExamples = { Lost: 'lost', Append: 'append', Read: 'read' } as const;
const uncertainOutcomes = [failureExamples.Lost, failureExamples.Append, failureExamples.Read] as const;

async function uncertainRefusal(mode: typeof uncertainOutcomes[number])
{
  await setup();
  await participant();
  const append = fixture.nats.store.append.bind(fixture.nats.store);
  let attempted = false;
  let committed = false;
  async function uncertain(command: AppendCommand): Promise<never>
  {
    attempted = true;
    if (mode !== failureExamples.Append) {
      const result = await append(command);
      committed = result.status === appendExamples.Saved;
    }
    throw new Error('private-error-canary');
  }
  const uncertainWrites = vi.spyOn(fixture.nats.store, 'append');
  uncertainWrites.mockImplementation(uncertain);
  const read = fixture.nats.store.readStream.bind(fixture.nats.store);
  async function* unreadable(...args: Parameters<typeof read>)
  {
    if (mode === failureExamples.Read && committed && args[0].startsWith('view-')) {
      throw new Error('private-read-canary');
    }
    yield* read(...args);
  }
  const unavailableReads = vi.spyOn(fixture.nats.store, 'readStream');
  unavailableReads.mockImplementation(unreadable);
  const reply = await post(body, 'bob');
  const attemptObserved = expect(attempted);
  attemptObserved.toBe(true);
  const refusalCode = expect(reply.statusCode);
  refusalCode.toBe(mode === failureExamples.Lost ? 403 : 503);
  const refusalBody = expect(commandReply.parse(reply.json()));
  refusalBody.toEqual(mode === failureExamples.Lost
    ? { status: controlExamples.Refused, reason: refusalExamples.Requester }
    : { status: controlExamples.Unavailable });
  vi.restoreAllMocks();
  const recordCount = expect(await refusalRows());
  recordCount.toHaveLength(mode === failureExamples.Append ? 0 : 1);
}
it.each(uncertainOutcomes)(
  'confirms the saved refusal or reports unavailable after %s uncertainty', uncertainRefusal);

async function refusalRestart()
{
  await setup();
  await participant();
  const initialCode = expect((await post(body, 'bob')).statusCode);
  initialCode.toBe(403);
  const saved = await refusalRows();
  const savedCount = expect(saved);
  savedCount.toHaveLength(1);
  await app.close();
  await fixture.nats.stop();
  await fixture.nats.restart();
  const store = await createEventStore(fixture.nats.connection);
  const chat = { ...fixture, store, silo: 'test' };
  app = buildServer(fixture.config, { chat, takeoverRequestsEnabled: true });
  const append = vi.spyOn(store, 'append');
  // Require saved history to answer; broker duplicate detection cannot help here.
  const recoveredCode = expect((await post(body, 'bob')).statusCode);
  recoveredCode.toBe(403);
  const writesAfterRestart = expect(append).not;
  writesAfterRestart.toHaveBeenCalled();
  for (const changed of [{ ...body, generation: 2 },
    { ...body, requesterEventId: 'changed' }]) {
    const changedBindingCode = expect((await post(changed, 'bob')).statusCode);
    changedBindingCode.toBe(409);
  }
  const changedMemberCode = expect((await post(body, 'alice')).statusCode);
  changedMemberCode.toBe(409);
  await otherChat();
  const changedChatCode = expect((await post(body, 'alice', 'other')).statusCode);
  changedChatCode.toBe(409);
  const sameRefusal = expect(await refusalRows());
  sameRefusal.toEqual(saved);
  const writesAfterRetries = expect(append).not;
  writesAfterRetries.toHaveBeenCalled();
}
it('recovers refusals after server restart and conflicts on changed actor or request',
  refusalRestart);

const removalSteps = [failureExamples.Read, failureExamples.Append] as const;

async function removalDuringRefusal(stage: typeof removalSteps[number])
{
  await setup();
  await participant();
  const store = fixture.nats.store;
  const read = store.readStream.bind(store);
  const append = store.append.bind(store);
  let removed = false;
  async function removeMember()
  {
    if (removed)
      return;
    removed = true;
    await fixture.append('member-bob', 'member.removed', {
      memberId: 'bob', removedBy: 'alice',
    });
  }
  async function* removeDuringRead(...args: Parameters<typeof read>)
  {
    yield* read(...args);
    if (stage === failureExamples.Read && args[0] === `view-${body.commandId}`)
      await removeMember();
  }
  async function removeDuringAppend(command: AppendCommand)
  {
    if (stage === failureExamples.Append)
      await removeMember();
    return append(command);
  }
  const reads = vi.spyOn(store, 'readStream');
  reads.mockImplementation(removeDuringRead);
  const writes = vi.spyOn(store, 'append');
  writes.mockImplementation(removeDuringAppend);
  const response = await post(body, 'bob');
  const membershipRemoval = expect(removed);
  membershipRemoval.toBe(true);
  const privateReason = expect(commandReply.parse(response.json())).not;
  privateReason.toEqual({ status: controlExamples.Refused, reason: refusalExamples.Requester });
  vi.restoreAllMocks();
  const refusalsAfterRemoval = expect(await refusalRows());
  refusalsAfterRemoval.toEqual([]);
}
it.each(removalSteps)(
  'saves no refusal when membership ends during refusal %s', removalDuringRefusal);

async function retainsAuthorityDeadline()
{
  await setup();
  const store = fixture.nats.store;
  const append = store.append.bind(store);
  const read = store.readStream.bind(store);
  let originalDeadline: number | undefined;
  let refusalDeadline: number | undefined;
  let readbackDeadline: number | undefined;
  async function conflict(command: AppendCommand)
  {
    const parsed = parseEventByType(command.event);
    if (!parsed.success)
      throw new Error('Expected a valid event');
    if (parsed.event.type === TakeoverRecord.Requested) {
      originalDeadline = command.deadline;
      return { status: appendExamples.Conflict } as const;
    }
    refusalDeadline = command.deadline;
    return append(command);
  }
  async function* readback(...args: Parameters<typeof read>)
  {
    if (refusalDeadline && args[0] === `view-${body.commandId}`)
      readbackDeadline = args[2];
    yield* read(...args);
  }
  const conflictingWrite = vi.spyOn(store, 'append');
  conflictingWrite.mockImplementation(conflict);
  const confirmationRead = vi.spyOn(store, 'readStream');
  confirmationRead.mockImplementation(readback);
  const conflictCode = expect((await post()).statusCode);
  conflictCode.toBe(409);
  const firstDeadline = expect(originalDeadline);
  firstDeadline.toBeTypeOf('number');
  const saveDeadline = expect(refusalDeadline);
  saveDeadline.toBe(originalDeadline);
  const confirmationDeadline = expect(readbackDeadline);
  confirmationDeadline.toBe(originalDeadline);
  const recordCount = expect(await refusalRows());
  recordCount.toHaveLength(1);
}
it('keeps the checked authority deadline after an intent append conflicts',
  retainsAuthorityDeadline);

const firstOutcomes = [ControlPhase.Requested, controlExamples.Refused] as const;

async function racesAcceptedAndRefused(first: typeof firstOutcomes[number])
{
  await setup();
  const stale = { ...body, generation: 2 };
  const append = fixture.nats.store.append.bind(fixture.nats.store);
  const both = Promise.withResolvers<void>();
  const firstSaved = Promise.withResolvers<void>();
  let arrivals = 0;
  async function ordered(command: AppendCommand)
  {
    arrivals++;
    if (arrivals === 2)
      both.resolve();
    await both.promise;
    const parsed = parseEventByType(command.event);
    if (!parsed.success)
      throw new Error('Expected a valid event');
    if (parsed.event.type !== `takeover.${first}`)
      await firstSaved.promise;
    const result = await append(command);
    if (parsed.event.type === `takeover.${first}`)
      firstSaved.resolve();
    return result;
  }
  const orderedWrites = vi.spyOn(fixture.nats.store, 'append');
  orderedWrites.mockImplementation(ordered);
  const replies = await Promise.all([post(), post(stale)]);
  vi.restoreAllMocks();
  const saved = await refusalRows();
  for await (const row of fixture.nats.store.readStream(computerSubject)) {
    if (row.event.type === TakeoverRecord.Requested)
      saved.push(row);
  }
  const outcomeCount = expect(saved);
  outcomeCount.toHaveLength(1);
  const eventKind = expect(saved[0]?.event.type);
  eventKind.toBe(`takeover.${first}`);
  const firstCode = expect(replies[0]?.statusCode);
  firstCode.toBe(first === ControlPhase.Requested ? 202 : 409);
  const staleCode = expect(replies[1]?.statusCode);
  staleCode.toBe(409);
  const before = await fixture.nats.store.head();
  const repeatedRequest = await post();
  const firstRetry = expect(commandReply.parse(repeatedRequest.json()));
  firstRetry.toEqual(commandReply.parse(replies[0]?.json()));
  const staleResponse = await post(stale);
  const staleRetry = expect(commandReply.parse(staleResponse.json()));
  staleRetry.toEqual(commandReply.parse(replies[1]?.json()));
  const unchangedHead = expect(await fixture.nats.store.head());
  unchangedHead.toBe(before);
}
it.each(firstOutcomes)(
  'saves one outcome when acceptance and refusal race, %s first', racesAcceptedAndRefused);

async function refusalInConversationHistory()
{
  await setup();
  await participant();
  const initialCode = expect((await post(body, 'bob')).statusCode);
  initialCode.toBe(403);
  await fixture.runner.initialise(auditTrail);
  await fixture.runner.run(auditTrail);
  function history(member: string)
  {
    const request = { url: '/api/conversations/chat/history', headers: headers(member) };
    return app.inject(request);
  }
  const response = await history('bob');
  const historyCode = expect(response.statusCode);
  historyCode.toBe(200);
  const expected = auditResponseSchema.parse(response.json());
  const refusalCount = expect(expected.rows);
  refusalCount.toHaveLength(1);
  const firstRefusal = expect(expected.rows[0]);
  firstRefusal.toMatchObject({ conversationId: 'chat', requesterId: 'bob',
    records: [{ type: refusalRecord, actor: { kind: accountExamples.Person, id: 'bob' } }] });
  const outsiderCode = expect((await history('outsider')).statusCode);
  outsiderCode.toBe(403);
  const authorResponse = await history('alice');
  const authorHistory = expect(auditResponseSchema.parse(authorResponse.json()));
  authorHistory.toMatchObject({ rows: [] });
  await fixture.runner.rebuild(auditTrail);
  const rebuiltResponse = await history('bob');
  const rebuiltHistory = expect(auditResponseSchema.parse(rebuiltResponse.json()));
  rebuiltHistory.toEqual(expected);
  await fixture.append('member-bob', 'member.removed', {
    memberId: 'bob', removedBy: 'alice',
  });
  const removedMemberCode = expect((await history('bob')).statusCode);
  removedMemberCode.toBe(403);
}
it('shows a refusal only in its authenticated requester history, including after rebuild',
  refusalInConversationHistory);

async function refusalKeepsPausedProofAndViewer()
{
  const readable = new PassThrough();
  const writable = new PassThrough();
  writable.resume();
  const desktop = Duplex.from({ readable, writable });
  const greeting = Buffer.from('RFB 003.008\n');
  function open()
  {
    readable.write(greeting);
    return Promise.resolve(desktop);
  }
  await setup(true, open);
  await participant();
  const initialCode = expect((await post()).statusCode);
  initialCode.toBe(202);
  const binding = { assistantId: 'assistant', computerId: 'desktop', generation: 1,
    podUid: 'fixture', takeoverId: body.commandId, affectedTurnIds: [],
    bridgeEpoch: 'bridge', supervisorEpoch: 'supervisor' };
  await fixture.append(computerSubject, TakeoverRecord.Pausing, { ...binding,
    executionProof: 'exited', quietProof: controlExamples.Unavailable });
  await fixture.append(computerSubject, TakeoverRecord.Paused, { ...binding,
    quietProof: 'complete' });
  const before = await computerState();
  const accessOptions = { ...fixture, silo: 'test', store: fixture.nats.store };
  const bridge = await takeoverProbe(accessOptions);
  bridge.gate.mockClear();
  const admissionHeaders = { ...headers(), 'x-opencrane-view': '1' };
  const admission = await app.inject({ method: methodExamples.Post, url: '/api/conversations/chat/view',
    headers: admissionHeaders });
  const admissionCode = expect(admission.statusCode);
  admissionCode.toBe(200);
  const { ticket } = liveViewAdmissionSchema.parse(admission.json());
  const address = await app.listen({ host: '127.0.0.1', port: 0 });
  const url = `${address.replace('http:', 'ws:')}/ws/conversations/chat/view`;
  const socket = new WebSocket(url, ['binary', ticket], { headers: admissionHeaders });
  const notices = recordLeaseNotices(socket);
  try {
    const viewerGreeting = expect(await nextBinaryMessage(socket));
    viewerGreeting.toEqual(greeting);
    body = { ...body, commandId: 'refused-while-paused' };
    const refusedResponse = await post(body, 'bob');
    const refusalBody = expect(commandReply.parse(refusedResponse.json()));
    refusalBody.toEqual({
      status: controlExamples.Refused, reason: refusalExamples.Requester,
    });
    const refusalCount = expect(await refusalRows());
    refusalCount.toHaveLength(1);
    const pausedComputer = expect(await computerState());
    pausedComputer.toEqual(before);
    const pausedResponse = await get();
    const pausedStatus = expect(statusReply.parse(pausedResponse.json()));
    pausedStatus.toMatchObject({ status: ControlPhase.Paused });
    const count = notices.length;
    function renewed()
    {
      return notices.length > count;
    }
    await until(renewed);
    for (const entry of notices) {
      const renewedLease = expect(entry.notice.lease);
      renewedLease.toBe('valid');
    }
    const security = nextBinaryMessage(socket);
    socket.send(greeting);
    readable.write(Buffer.from([1, 1]));
    const securityTypes = expect(await security);
    securityTypes.toEqual(Buffer.from([1, 1]));
    const viewerState = expect(socket.readyState);
    viewerState.toBe(WebSocket.OPEN);
    await bridge.control.send();
    await bridge.control.settled();
    const controlGate = expect(bridge.gate).not;
    controlGate.toHaveBeenCalled();
    const bridgeMessages = expect(bridge.send).not;
    bridgeMessages.toHaveBeenCalled();
    const bridgeStops = expect(bridge.stopExecution).not;
    bridgeStops.toHaveBeenCalled();
  } finally {
    const closed = socketClose(socket);
    socket.terminate();
    await closed;
  }
}
it('keeps quiet proof, bridge state and an open viewer after a refused attempt',
  refusalKeepsPausedProofAndViewer);

async function unavailableOutcomeCheck()
{
  await setup();
  await participant();
  const store = fixture.nats.store;
  const append = store.append.bind(store);
  const read = store.readStream.bind(store);
  let appending = false;
  async function checkedAppend(command: AppendCommand)
  {
    appending = true;
    return append(command);
  }
  async function* unavailable(...args: Parameters<typeof read>)
  {
    if (appending && args[0] === `view-${body.commandId}`) {
      throw new Error('Outcome read unavailable');
    }
    yield* read(...args);
  }
  const writes = vi.spyOn(store, 'append');
  writes.mockImplementation(checkedAppend);
  const reads = vi.spyOn(store, 'readStream');
  reads.mockImplementation(unavailable);
  const unavailableCode = expect((await post(body, 'bob')).statusCode);
  unavailableCode.toBe(503);
  const writeAttempt = expect(appending);
  writeAttempt.toBe(true);
  vi.restoreAllMocks();
  const refusalCount = expect(await refusalRows());
  refusalCount.toEqual([]);
}
it('saves nothing when the outcome check inside the refusal append is unavailable',
  unavailableOutcomeCheck);

/** Refuse a failed membership lookup even when the rejection resembles a recognised error. */
async function keepsUnexpectedFailuresPrivate()
{
  await setup();
  const before = await fixture.nats.store.head();
  const membership = vi.spyOn(fixture.feed, 'memberId');
  const lookalike = { name: 'RequesterOnly', message: 'private-identity-failure' };
  const failures = [Symbol('private-symbol'), lookalike, null];
  for (const cause of failures)
  {
    membership.mockRejectedValueOnce(cause);
    const response = await post();
    const status = expect(response.statusCode);
    status.toBe(503);
    const payload = expect(response.body);
    payload.toBe('{"status":"unavailable"}');
    const cache = expect(response.headers['cache-control']);
    cache.toBe('no-store');
  }
  const lookups = expect(membership);
  lookups.toHaveBeenCalledTimes(failures.length);
  const after = expect(await fixture.nats.store.head());
  after.toBe(before);
  const attempts = expect(desktopCalls);
  attempts.toBe(0);
}

it('keeps unexpected membership failures private without recording intent',
  keepsUnexpectedFailuresPrivate);
