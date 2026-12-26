/** @file Check access during a live view while chat activity continues. */

import assert from 'node:assert/strict';
import { once } from 'node:events';
import type { ClientRequest, IncomingMessage } from 'node:http';
import { Duplex, PassThrough } from 'node:stream';
import { setTimeout as delay } from 'node:timers/promises';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { WebSocket } from 'ws';
import { z } from 'zod';

import { liveViewAdmissionSchema } from '@opencrane/protocol-computers-viewing';
import { encodeSession } from '@opencrane/auth/session';
import { until } from '@opencrane/authz/testing';
import { getEventDefinition } from '@opencrane/events/event-lookup';
import type { EventPayload } from '@opencrane/events-definitions/types';
import { envelope } from '@opencrane/event-store/model-event';
import { history } from '@opencrane/event-store/event-history';
import { viewAccess, ViewAccessRefused } from '@opencrane/computers-viewing/access';
import { conversations } from '@opencrane/projections/conversations';

import { reviewedRemoval } from '../../../support/people/reviewed-removal.ts';
import { viewFixture } from '../../../support/viewing/view-fixture.ts';
import { recordLeaseNotices } from '../../../support/viewing/viewer-messages.ts';
import {
  AccessRole, ActorId, SharedEvent, SessionContext,
} from '../../../conversations/examples.ts';

const chatRead = 'chat creation read';
const computerRead = 'computer read';
const firstTurn = 'turn-1';
const conversationClosed = 'conversation.closed';
const validNotice = 'valid';
const chatStream = 'conversation-chat';
const computerStream = 'computer-assistant';
const viewStopped = 'computer.view_stopped';
const viewRefused = 'computer.view_refused';
const pausedNotice = 'paused';
const viewStarted = 'computer.view_started';
const memberRemoved = 'member.removed';
const participantRemoved = 'participant.removed';
const upgradeStage = 'upgrade';
const requestedControl = 'requester_requested';

const viewReason = z.object({ reason: z.string() });
const optionalReason = viewReason.optional();

type Fixture = Awaited<ReturnType<typeof viewFixture>>;
type InjectionPoint = typeof chatRead | typeof computerRead;
interface Injection {
  subject: string;
  type: string;
  data: EventPayload;
  project: boolean;
}
interface CloseResult {
  code: number;
  reason: string;
  at: number;
}
const injectionPoints: InjectionPoint[] = [chatRead, computerRead];
const activityTypes = [
  SharedEvent.TurnStarted, SharedEvent.TurnCompleted, SharedEvent.TurnFailed,
  'agent.turn_stop_requested', SharedEvent.MessagePosted, 'file.uploaded', 'file.delivered',
  'participant.added', participantRemoved, 'file.rejected',
];
let fixture: Fixture | undefined;
let socket: WebSocket | undefined;

/** Close the viewer and release test services even after a failed access check. */
async function cleanup()
{
  socket?.terminate();
  socket = undefined;
  vi.restoreAllMocks();
  await fixture?.close();
  fixture = undefined;
  vi.unstubAllEnvs();
}
afterEach(cleanup);

/** Keep the desktop available while the viewer asks for access. */
function openDesktop()
{
  const writable = new PassThrough();
  writable.resume();
  const streams = { readable: new PassThrough(), writable };
  return Promise.resolve(Duplex.from(streams));
}

/** Start a fresh desktop with an authorised member. */
async function createFixture(open = openDesktop)
{
  const current = await viewFixture(open);
  fixture = current;
  return current;
}

/** Use the event catalogue to supply the normal activity payload. */
function catalogueExample(type: string): EventPayload
{
  const definition = getEventDefinition(type);
  if (!definition)
    throw new Error(`Missing event definition: ${type}`);
  return definition.example;
}

/** Prepare the event to append during a viewer access check. */
function eventInjection(
  subject: string, type: string, overrides: EventPayload, project = false,
): Injection
{
  const data = { ...catalogueExample(type), ...overrides };
  return { subject, type, data, project };
}

/** Tie a saved chat event to the conversation shown in the viewer. */
function conversationEvent(type: string, turnId = firstTurn)
{
  const overrides: Record<string, string> = { conversationId: 'chat' };
  const example = catalogueExample(type);
  if ('turnId' in example) {
    overrides['turnId'] = turnId;
  }
  if ('participantId' in example) {
    overrides['participantId'] = ActorId.Bob;
  }
  let subject = chatStream;
  if (type.startsWith('participant.') || type === conversationClosed) {
    subject = 'participation-chat';
  }
  return eventInjection(subject, type, overrides);
}

/** Append the event to the fixture and update the projection when requested. */
async function appendInjection(current: Fixture, injection: Injection)
{
  return current.append(injection.subject, injection.type, injection.data, injection.project);
}

/** Sign the viewing request as the original member. */
function requestHeaders(current: Fixture)
{
  const session = {
    sub: ActorId.Alice, orgId: 'org-test', roles: [], authTime: 1,
    exp: Math.floor(Date.now() / 1000) + 120,
  };
  const cookie = encodeSession(current.config, session);
  return {
    origin: new URL(current.config.redirectUri).origin,
    'x-opencrane-view': '1', cookie: `${current.config.cookieName}=${cookie}`,
  };
}

/** Ask for a ticket to the desktop used in the session. */
async function admission(current: Fixture, headers = requestHeaders(current))
{
  const request = {
    method: 'POST' as const, url: '/api/conversations/chat/view',
    headers,
  };
  return current.app.inject(request);
}

/** Require a valid ticket before opening a live connection. */
async function admit(current: Fixture)
{
  const headers = requestHeaders(current);
  const response = await admission(current, headers);
  assert.equal(response.statusCode, 200);
  const issued = liveViewAdmissionSchema.parse(response.json());
  const listenOptions = { host: '127.0.0.1', port: 0 };
  const address = await current.app.listen(listenOptions);
  const url = `${address.replace('http:', 'ws:')}/ws/conversations/chat/view`;
  return { url, ticket: issued.ticket, headers };
}
type Admitted = Awaited<ReturnType<typeof admit>>;

/** Leave a failed upgrade to the observer of the HTTP response. */
function ignoreSocketError()
{
  // Allow deliberate refusals and revocations to reach the assertions.
}

/** Present the issued ticket to the live viewing socket. */
function connect(admitted: Admitted)
{
  const options = { headers: admitted.headers };
  const viewer = new WebSocket(admitted.url, ['binary', admitted.ticket], options);
  viewer.on('error', ignoreSocketError);
  socket = viewer;
  return viewer;
}

/** Track renewals and capture the reason and time of disconnect. */
function observeViewer(viewer: WebSocket)
{
  const notices = recordLeaseNotices(viewer);
  const closed = Promise.withResolvers<CloseResult>();
  let closeResult: CloseResult | undefined;

  /** Keep the first closing reason reported by the desktop connection. */
  function recordClose(code: number, reason: Buffer)
  {
    closeResult = { code, reason: String(reason), at: performance.now() };
    closed.resolve(closeResult);
  }

  /** Find evidence that the viewer received an access renewal. */
  function hasValidNotice()
  {
    /** Identify a valid renewal notice. */
    function valid(entry: (typeof notices)[number])
    {
      return entry.notice.lease === validNotice;
    }
    return notices.some(valid);
  }

  /** Report a disconnect only once the socket has closed. */
  function result()
  {
    return closeResult;
  }
  viewer.once('close', recordClose);
  return { viewer, notices, closed: closed.promise, hasValidNotice, result };
}
type ObservedViewer = ReturnType<typeof observeViewer>;

/** Open the desktop and wait for the first renewal notice. */
async function startViewer(current: Fixture)
{
  const admitted = await admit(current);
  const viewer = connect(admitted);
  const observed = observeViewer(viewer);
  await once(observed.viewer, 'open');
  await until(observed.hasValidNotice);
  return observed;
}

// Save an event while a real access check is reading the chat or computer.

/** Insert activity during the selected read and expose the append time. */
function armInjection(current: Fixture, point: InjectionPoint, injection: Injection,
  skipReads = 0, persistent = false)
{
  const state = { armed: true, injectedAt: 0, skipped: 0, count: 0 };
  const injected = Promise.withResolvers<void>();
  const readStream = current.nats.store.readStream.bind(current.nats.store);
  const subject = point === chatRead ? chatStream : computerStream;
  let appendTail = Promise.resolve();

  /** Record the exact time the saved activity becomes visible. */
  async function appendEvent()
  {
    state.count++;
    let next = injection;
    if (persistent) {
      next = conversationEvent(SharedEvent.TurnCompleted, `turn-${state.count}`);
    }
    await appendInjection(current, next);
    state.injectedAt = performance.now();
    injected.resolve();
  }

  /** Append the selected event while the access check is in progress. */
  async function* readWithEvent(...args: Parameters<typeof readStream>)
  {
    if (state.armed && args[0] === subject) {
      if (state.skipped < skipReads) {
        state.skipped++;
      } else {
        state.armed = persistent;
        appendTail = appendTail.then(appendEvent);
        await appendTail;
      }
    }
    yield* readStream(...args);
  }

  const read = vi.spyOn(current.nats.store, 'readStream');
  read.mockImplementation(readWithEvent);
  return { state, injected: injected.promise };
}

/** Read the last recorded reason for closing the viewer. */
async function stopReason(current: Fixture)
{
  const records = await history(current.nats.store, 'view-*', 'test');

  /** Select the end of the viewing session. */
  function stopped(row: (typeof records)[number])
  {
    return row.event.type === viewStopped;
  }
  const stop = records.find(stopped);
  const data = optionalReason.parse(stop?.event.data);
  return data?.reason;
}

/** Ensure a successful viewing request did not record a denial. */
async function expectNoRefusal(current: Fixture)
{
  const records = await history(current.nats.store, 'view-*', 'test');

  /** Recognise a saved viewer refusal. */
  function refused(row: (typeof records)[number])
  {
    return row.event.type === viewRefused;
  }
  assert.equal(records.some(refused), false);
}

/** Wait for a renewal after ordinary activity and check the socket is open. */
async function expectStaysOpen(current: Fixture, observed: ObservedViewer, appendedAt: number)
{

  /** Identify a renewal sent after the injected activity. */
  function validAfterAppend(entry: (typeof observed.notices)[number])
  {
    return entry.at >= appendedAt + 2500 && entry.notice.lease === validNotice;
  }

  /** Find a renewal that proves the viewer is still authorised. */
  function renewed()
  {
    return observed.notices.some(validAfterAppend);
  }
  await until(renewed, 5000);
  assert.equal(observed.viewer.readyState, WebSocket.OPEN);
  assert.equal(observed.result(), undefined);
  assert.equal(await stopReason(current), undefined);
}

/** Require a timely socket close and a saved reason after access ends. */
async function expectRevoked(current: Fixture, observed: ObservedViewer, appendedAt: number,
  label: string)
{
  const closed = await observed.closed;
  assert.equal(closed.code, 4003);
  assert.equal(closed.reason, 'access_changed');
  const elapsed = closed.at - appendedAt;
  assert.ok(elapsed < 2000);

  /** Select the end of the viewing session. */
  async function stopped()
  {
    return await stopReason(current) !== undefined;
  }
  await until(stopped);
  assert.equal(await stopReason(current), 'access_changed');
  console.info(`Revocation ${label}: ${Math.round(elapsed)} ms`);
  return closed;
}

/** Check that activity during one access read leaves the viewer connected. */
async function keepsViewerOpen(injection: Injection, point: InjectionPoint)
{
  const current = await createFixture();
  const observed = await startViewer(current);
  const armed = armInjection(current, point, injection);
  await armed.injected;
  await expectStaysOpen(current, observed, armed.state.injectedAt);
  return { observed, appendedAt: armed.state.injectedAt };
}
async function keepsChatActivityOpen(type: string)
{
  const result = await keepsViewerOpen(conversationEvent(type), computerRead);
  if (!type.startsWith('participant.')) {
    /** Find a pause caused by a chat event. */
    function pausedAfterActivity(entry: (typeof result.observed.notices)[number])
    {
      return entry.at > result.appendedAt && entry.notice.lease === pausedNotice;
    }
    assert.equal(result.observed.notices.some(pausedAfterActivity), false);
  }
}
async function keepsRoleChangeOpen()
{
  const details = { memberId: ActorId.Alice, newRole: AccessRole.Admin, changedBy: AccessRole.Owner };
  const injection = eventInjection('member-alice', SharedEvent.MemberRoleChanged, details, true);
  await keepsViewerOpen(injection, chatRead);
}
function chatActivityTests()
{
  it.each(activityTypes)('%s during the computer read keeps the viewer open',
    keepsChatActivityOpen, 30_000);
  it('a member role change that keeps access keeps alice viewing', keepsRoleChangeOpen, 30_000);
}
describe('chat activity during an access check', chatActivityTests);

async function admitsDuringActivity()
{
  const current = await createFixture();
  const injection = conversationEvent(SharedEvent.TurnCompleted);
  const armed = armInjection(current, computerRead, injection);
  const response = await admission(current);
  await armed.injected;
  assert.equal(response.statusCode, 200);
  const admitted = liveViewAdmissionSchema.parse(response.json());
  assert.equal(typeof admitted.ticket, 'string');
  await expectNoRefusal(current);
}
async function opensDuringActivity()
{
  const current = await createFixture();
  const admitted = await admit(current);
  const injection = conversationEvent(SharedEvent.TurnCompleted);
  armInjection(current, chatRead, injection);
  const viewer = connect(admitted);
  await once(viewer, 'open');
  const records = await history(current.nats.store, 'view-*', 'test');
  function started(row: (typeof records)[number])
  {
    return row.event.type === viewStarted;
  }
  assert.equal(records.some(started), true);
  await expectNoRefusal(current);
}
async function keepsFirstCheckOpen()
{
  const current = await createFixture();
  const admitted = await admit(current);
  const injection = conversationEvent(SharedEvent.TurnCompleted);
  const armed = armInjection(current, chatRead, injection, 1);
  const viewer = connect(admitted);
  const observed = observeViewer(viewer);
  await armed.injected;
  await expectStaysOpen(current, observed, armed.state.injectedAt);
}
function openingTests()
{
  it('a turn report inside the admission check still issues a ticket', admitsDuringActivity, 30_000);
  it('a turn report inside the upgrade check still opens the socket', opensDuringActivity, 30_000);
  it('a turn report inside the first lease check keeps the socket', keepsFirstCheckOpen, 30_000);
}
describe('opening the viewer while chat activity lands', openingTests);

/** Choose the saved membership or conversation change that ends viewing. */
function revocation(type: string)
{
  if (type === memberRemoved) {
    const overrides = { memberId: ActorId.Alice };
    return eventInjection('member-alice', type, overrides);
  }
  const details: Record<string, string> = { conversationId: 'chat' };
  if (type === participantRemoved) {
    details['participantId'] = ActorId.Alice;
  }
  let subject = chatStream;
  if (type === participantRemoved || type === conversationClosed) {
    subject = 'participation-chat';
  }
  return eventInjection(subject, type, details);
}
const revocationCases: { type: string; point: InjectionPoint }[] = [];
for (const type of [participantRemoved, conversationClosed, memberRemoved]) {
  for (const point of injectionPoints) {
    const testCase = { type, point };
    revocationCases.push(testCase);
  }
}
async function closesRevocation(testCase: (typeof revocationCases)[number])
{
  const current = await createFixture();
  const observed = await startViewer(current);
  const injection = revocation(testCase.type);
  const armed = armInjection(current, testCase.point, injection);
  await armed.injected;
  const label = `${testCase.type} / ${testCase.point}`;
  await expectRevoked(current, observed, armed.state.injectedAt, label);
}
async function closesDuringContinuousActivity(revokedType: string)
{
  const current = await createFixture();
  const observed = await startViewer(current);
  const injection = conversationEvent(SharedEvent.TurnCompleted);
  const armed = armInjection(current, computerRead, injection, 0, true);
  await armed.injected;
  await delay(1000);
  assert.equal(observed.viewer.readyState, WebSocket.OPEN);
  const revoked = revocation(revokedType);
  await appendInjection(current, revoked);
  const revokedAt = performance.now();
  await expectRevoked(current, observed, revokedAt, `${revokedType} / continuous activity`);
}
async function refusesRevokedUpgrade()
{
  const current = await createFixture();
  const admitted = await admit(current);
  const injection = revocation(participantRemoved);
  const injectionState = armInjection(current, chatRead, injection);
  const viewer = connect(admitted);
  const result = Promise.withResolvers<number>();

  /** Recognise a saved viewer refusal. */
  function refused(_request: ClientRequest, response: IncomingMessage)
  {
    result.resolve(response.statusCode ?? 0);
    response.resume();
    viewer.terminate();
  }
  function opened()
  {
    result.resolve(101);
  }
  viewer.once('unexpected-response', refused);
  viewer.once('open', opened);
  await injectionState.injected;
  const status = await result.promise;
  assert.equal(status, 403);
  const records = await history(current.nats.store, 'view-*', 'test');

  /** Identify a refused upgrade in the saved records. */
  function upgradeRefused(row: (typeof records)[number])
  {
    if (row.event.type !== viewRefused) {
      return false;
    }
    const data = viewReason.parse(row.event.data);
    return data.reason === upgradeStage;
  }
  assert.equal(records.some(upgradeRefused), true);
}
function revocationTests()
{
  it.each(revocationCases)('$type at $point closes within 2,000 ms', closesRevocation, 30_000);
  it.each([participantRemoved, memberRemoved])(
    'closes within 2,000 ms for %s while every check sees chat activity',
    closesDuringContinuousActivity, 30_000);
  it('refuses the upgrade when the participant is removed during its chat check',
    refusesRevokedUpgrade, 30_000);
}
describe('real revocations during an access check still close the viewer', revocationTests);

async function closesRemovedMemberBeforeSlowDesktopRead(laterInvitation: boolean)
{
  const readable = new PassThrough();

  /** Supply desktop frames throughout a pending access read. */
  function openStreamingDesktop()
  {
    const writable = new PassThrough();
    writable.resume();
    const streams = { readable, writable };
    return Promise.resolve(Duplex.from(streams));
  }
  const current = await createFixture(openStreamingDesktop);
  const observed = await startViewer(current);
  const options = { silo: 'test', store: current.nats.store, binding: current.binding,
    feed: current.feed, db: current.db };
  const remove = await reviewedRemoval(current.app, current.config, options, current.runner);
  const frame = Buffer.alloc(20);
  frame.writeUInt16BE(1, 2);
  frame.writeUInt16BE(1, 8);
  frame.writeUInt16BE(1, 10);
  const frameTimes: number[] = [];

  /** Remember the last desktop frame sent before permission ends. */
  function recordFrame(bytes: Buffer, binary: boolean)
  {
    if (binary && bytes.equals(frame)) {
      frameTimes.push(performance.now());
    }
  }

  /** Simulate another update from the live desktop. */
  function sendFrame()
  {
    if (!readable.destroyed) {
      readable.write(frame);
    }
  }

  /** Wait until the viewer receives a desktop update. */
  function hasFrame()
  {
    return frameTimes.length > 0;
  }
  observed.viewer.on('message', recordFrame);
  const init = Buffer.alloc(24);
  init.writeUInt16BE(1);
  init.writeUInt16BE(1, 2);
  init[4] = 32;
  const setup = Buffer.concat([
    Buffer.from('RFB 003.008\n'), Buffer.from([1, 1]), Buffer.alloc(4), init,
  ]);
  readable.write(setup);
  const frames = setInterval(sendFrame, 25);
  const releaseDesktopRead = Promise.withResolvers<void>();
  const desktopReadStarted = Promise.withResolvers<void>();
  const readStream = current.nats.store.readStream.bind(current.nats.store);

  /** Hold an unrelated desktop read while the member loses access. */
  async function* slowDesktopRead(...args: Parameters<typeof readStream>)
  {
    if (args[0] === computerStream) {
      desktopReadStarted.resolve();
      await releaseDesktopRead.promise;
      throw new Error('Slow desktop read ended');
    }
    yield* readStream(...args);
  }
  try {
    await until(hasFrame);
    const readStreamSpy = vi.spyOn(current.nats.store, 'readStream');
    readStreamSpy.mockImplementation(slowDesktopRead);
    await desktopReadStarted.promise;
    const revokedAt = performance.now();
    await remove();
    const removalSequence = await current.nats.reader.head('member-alice');
    const removal = await current.nats.reader.readEvent(removalSequence);
    const eventCheck = expect(removal.event);
    eventCheck.toMatchObject({
      type: memberRemoved, subject: 'member-alice', data: { memberId: ActorId.Alice },
    });
    if (laterInvitation) {
      const invitation = {
        memberId: ActorId.Alice, invitationId: 'later-invite', email: 'a@example.test',
        role: AccessRole.Member, invitedBy: AccessRole.Owner,
      };
      const invited = eventInjection('member-alice', SharedEvent.MemberInvited, invitation);
      await appendInjection(current, invited);
    }
    const disconnectLimitMs = 2000;
    const lastFrameLimitMs = 1500;
    await delay(disconnectLimitMs);
    assert.notEqual(observed.result(), undefined, 'Removal must close the viewer within two seconds');
    // Keep sending frames so the test proves the server stops desktop bytes after removal.
    const lastFrame = frameTimes.at(-1);
    assert.ok(lastFrame !== undefined);
    assert.ok(lastFrame < revokedAt + lastFrameLimitMs);
    await expectRevoked(current, observed, revokedAt, 'member.removed / slow desktop read');
  } finally {
    clearInterval(frames);
    releaseDesktopRead.resolve();
  }
}
it.each([false, true])(
  'stops desktop bytes and closes within two seconds with a hung read (later invitation: %s)',
  closesRemovedMemberBeforeSlowDesktopRead, 30_000,
);

async function checksUnprojectedActivityOnce()
{
  const current = await createFixture();
  const events: ReturnType<typeof envelope>[] = [];
  for (let index = 0; index < 100; index++) {
    const details = { conversationId: 'chat', turnId: `older-turn-${index}` };
    const event = envelope('test', chatStream, SharedEvent.TurnCompleted, details);
    events.push(event);
  }
  await current.nats.seed(events);
  const readStream = current.nats.store.readStream.bind(current.nats.store);
  let conversationRows = 0;

  /** Measure how often the same conversation activity is read. */
  async function* countConversationRows(...args: Parameters<typeof readStream>)
  {
    for await (const row of readStream(...args)) {
      if (args[0] === chatStream) {
        conversationRows++;
      }
      yield row;
    }
  }
  const readStreamSpy = vi.spyOn(current.nats.store, 'readStream');
  readStreamSpy.mockImplementation(countConversationRows);
  const options = {
    store: current.nats.store, db: current.db, silo: 'test', binding: current.binding,
  };
  await viewAccess(options, ActorId.Alice, 'chat');
  assert.equal(conversationRows, 1);
  for (let attempt = 0; attempt < 3; attempt++) {
    conversationRows = 0;
    await viewAccess(options, ActorId.Alice, 'chat');
    assert.equal(conversationRows, 1);
  }
  await appendInjection(current, revocation(conversationClosed));
  await appendInjection(current, conversationEvent(SharedEvent.TurnCompleted));
  await assert.rejects(viewAccess(options, ActorId.Alice, 'chat'), ViewAccessRefused);
}
it('skips unprojected chat activity and still finds a later close',
  checksUnprojectedActivityOnce, 30_000);

async function publicCloseEndsOnlyItsViewer()
{
  const current = await createFixture();
  await current.append('conversation-other', SharedEvent.ConversationCreated, {
    conversationId: 'other', assistantId: 'assistant', createdBy: ActorId.Alice,
    mode: SessionContext.Agent,
  }, true);
  await current.runner.run(conversations);
  const first = await startViewer(current);
  const headers = requestHeaders(current);
  const ticketReply = await current.app.inject({ method: 'POST',
    url: '/api/conversations/other/view', headers });
  assert.equal(ticketReply.statusCode, 200);
  const ticket = liveViewAdmissionSchema.parse(ticketReply.json()).ticket;
  const address = current.app.server.address();
  if (!address || typeof address === 'string')
    throw new Error('Viewer address missing');
  const secondUrl = `ws://127.0.0.1:${address.port}/ws/conversations/other/view`;
  const second = new WebSocket(secondUrl, ['binary', ticket], { headers });
  second.on('error', ignoreSocketError);
  const other = observeViewer(second);
  try {
    await once(second, 'open');
    await until(other.hasValidNotice);
    for (let index = 0; index < 30; index++) {
      await appendInjection(current, conversationEvent('file.uploaded'));
    }
    const access = { store: current.nats.store, db: current.db,
      silo: 'test', binding: current.binding };
    const remainingAccess = await viewAccess(access, ActorId.Alice, 'chat');
    assert.notEqual(remainingAccess, undefined);
    assert.equal(first.viewer.readyState, WebSocket.OPEN);
    assert.equal(second.readyState, WebSocket.OPEN);
    await current.runner.run(conversations);
    const closed = await current.app.inject({ method: 'POST',
      url: '/api/conversations/chat/close', headers, payload: { id: 'public-close' } });
    assert.equal(closed.statusCode, 200);
    const closedAt = performance.now();
    await current.runner.run(conversations);
    await expectRevoked(current, first, closedAt, 'public close');
    await delay(1600);
    assert.equal(second.readyState, WebSocket.OPEN);
    assert.equal(other.result(), undefined);
  } finally {
    second.terminate();
  }
}
it('keeps a busy chat readable and ends only its viewer after public close',
  publicCloseEndsOnlyItsViewer, 30_000);

async function refusesRemovedMemberTickets()
{
  const current = await createFixture();
  const admitted = await admit(current);
  await appendInjection(current, revocation(memberRemoved));
  const invitation = {
    memberId: ActorId.Alice, invitationId: 'later-invite', email: 'a@example.test',
    role: AccessRole.Member, invitedBy: AccessRole.Owner,
  };
  const invited = eventInjection('member-alice', SharedEvent.MemberInvited, invitation);
  await appendInjection(current, invited);
  const response = await admission(current);
  assert.equal(response.statusCode, 403);
  const viewer = connect(admitted);
  const rejected = Promise.withResolvers<number>();

  /** Capture the status from the refused ticket upgrade. */
  function refuseUpgrade(_request: ClientRequest, upgrade: IncomingMessage)
  {
    rejected.resolve(upgrade.statusCode ?? 0);
    upgrade.resume();
    viewer.terminate();
  }

  /** Detect a connection that opened despite revoked access. */
  function acceptUpgrade()
  {
    rejected.resolve(101);
  }
  viewer.once('unexpected-response', refuseUpgrade);
  viewer.once('open', acceptUpgrade);
  assert.equal(await rejected.promise, 403);
}
it('refuses new tickets and old ticket upgrades after removal followed by an invitation',
  refusesRemovedMemberTickets, 30_000);
async function keepsViewerDuringControlIntent()
{
  const data = { assistantId: 'assistant', computerId: 'desktop', generation: 1,
    podUid: 'fixture', conversationId: 'chat', requesterId: ActorId.Alice,
    requesterEventId: 'message', takeoverId: 'control', leaseId: 'control',
    reason: requestedControl, affectedTurnIds: [] };
  const injection = eventInjection(computerStream, 'takeover.requested', data, false);
  await keepsViewerOpen(injection, computerRead);
}
it('keeps viewer delivery open when control intent arrives during access',
  keepsViewerDuringControlIntent, 30_000);
