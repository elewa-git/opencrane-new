/** @file Check that a viewer follows actual access changes while ordinary chat activity continues. */
import { liveViewAdmissionSchema } from '@opencrane/protocol-computers-viewing';
import { once } from 'node:events';
import type { ClientRequest, IncomingMessage } from 'node:http';
import { Duplex, PassThrough } from 'node:stream';
import { setTimeout as delay } from 'node:timers/promises';
import { encodeSession } from '@opencrane/auth/session';
import { until } from '@opencrane/authz/testing';
import { getEventDefinition } from '@opencrane/events/event-lookup';
import type { EventPayload } from '@opencrane/events-definitions/types';
import { envelope } from '@opencrane/event-store/model-event';
import { history } from '@opencrane/event-store/event-history';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { WebSocket } from 'ws';
import { z } from 'zod';
import { reviewedRemoval } from './support/people/reviewed-removal.ts';
import { viewFixture } from './support/viewing/view-fixture.ts';
import { recordLeaseNotices } from './support/viewing/viewer-messages.ts';
import { viewAccess, ViewAccessRefused } from '@opencrane/computers-viewing/access';
import { conversations } from '@opencrane/projections/conversations';

type Fixture = Awaited<ReturnType<typeof viewFixture>>;
type InjectionPoint = 'chat creation read' | 'computer read';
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
const injectionPoints: InjectionPoint[] = ['chat creation read', 'computer read'];
const activityTypes = [
  'agent.turn_started', 'agent.turn_completed', 'agent.turn_failed',
  'agent.turn_stop_requested', 'message.posted', 'file.uploaded', 'file.delivered',
  'participant.added', 'participant.removed', 'file.rejected',
];
let fixture: Fixture | undefined;
let socket: WebSocket | undefined;

async function cleanup() {
  socket?.terminate();
  socket = undefined;
  vi.restoreAllMocks();
  await fixture?.close();
  fixture = undefined;
  vi.unstubAllEnvs();
}
afterEach(cleanup);

function openDesktop() {
  const writable = new PassThrough();
  writable.resume();
  const streams = { readable: new PassThrough(), writable };
  return Promise.resolve(Duplex.from(streams));
}
async function createFixture(open = openDesktop) {
  const current = await viewFixture(open);
  fixture = current;
  return current;
}
function catalogueExample(type: string): EventPayload
{
  const definition = getEventDefinition(type);
  if (!definition)
    throw new Error(`Missing event definition: ${type}`);
  return definition.example;
}

function eventInjection(
  subject: string, type: string, overrides: EventPayload, project = false,
): Injection
{
  const data = { ...catalogueExample(type), ...overrides };
  return { subject, type, data, project };
}

function conversationEvent(type: string, turnId = 'turn-1')
{
  const overrides: Record<string, string> = { conversationId: 'chat' };
  const example = catalogueExample(type);
  if ('turnId' in example) {
    overrides['turnId'] = turnId;
  }
  if ('participantId' in example) {
    overrides['participantId'] = 'bob';
  }
  let subject = 'conversation-chat';
  if (type.startsWith('participant.') || type === 'conversation.closed') {
    subject = 'participation-chat';
  }
  return eventInjection(subject, type, overrides);
}
async function appendInjection(current: Fixture, injection: Injection) {
  return current.append(injection.subject, injection.type, injection.data, injection.project);
}
function requestHeaders(current: Fixture) {
  const session = {
    sub: 'alice', orgId: 'org-test', roles: [], authTime: 1,
    exp: Math.floor(Date.now() / 1000) + 120,
  };
  const cookie = encodeSession(current.config, session);
  return {
    origin: new URL(current.config.redirectUri).origin,
    'x-opencrane-view': '1', cookie: `${current.config.cookieName}=${cookie}`,
  };
}
async function admission(current: Fixture, headers = requestHeaders(current)) {
  const request = {
    method: 'POST' as const, url: '/api/conversations/chat/view',
    headers,
  };
  return current.app.inject(request);
}
async function admit(current: Fixture) {
  const headers = requestHeaders(current);
  const response = await admission(current, headers);
  expect(response.statusCode).toBe(200);
  const issued = liveViewAdmissionSchema.parse(response.json());
  const listenOptions = { host: '127.0.0.1', port: 0 };
  const address = await current.app.listen(listenOptions);
  const url = `${address.replace('http:', 'ws:')}/ws/conversations/chat/view`;
  return { url, ticket: issued.ticket, headers };
}
type Admitted = Awaited<ReturnType<typeof admit>>;
function ignoreSocketError() {
  // Allow deliberate refusals and revocations to reach the assertions.
}
function connect(admitted: Admitted) {
  const options = { headers: admitted.headers };
  const viewer = new WebSocket(admitted.url, ['binary', admitted.ticket], options);
  viewer.on('error', ignoreSocketError);
  socket = viewer;
  return viewer;
}
function observeViewer(viewer: WebSocket) {
  const notices = recordLeaseNotices(viewer);
  const closed = Promise.withResolvers<CloseResult>();
  let closeResult: CloseResult | undefined;
  function recordClose(code: number, reason: Buffer) {
    closeResult = { code, reason: String(reason), at: performance.now() };
    closed.resolve(closeResult);
  }
  function hasValidNotice() {
    function valid(entry: (typeof notices)[number]) {
      return entry.notice.lease === 'valid';
    }
    return notices.some(valid);
  }
  function result() {
    return closeResult;
  }
  viewer.once('close', recordClose);
  return { viewer, notices, closed: closed.promise, hasValidNotice, result };
}
type ObservedViewer = ReturnType<typeof observeViewer>;
async function startViewer(current: Fixture) {
  const admitted = await admit(current);
  const viewer = connect(admitted);
  const observed = observeViewer(viewer);
  await once(observed.viewer, 'open');
  await until(observed.hasValidNotice);
  return observed;
}

// Save an event while a real access check is reading the chat or computer.
function armInjection(current: Fixture, point: InjectionPoint, injection: Injection,
  skipReads = 0, persistent = false) {
  const state = { armed: true, injectedAt: 0, skipped: 0, count: 0 };
  const injected = Promise.withResolvers<void>();
  const readStream = current.nats.store.readStream.bind(current.nats.store);
  const subject = point === 'chat creation read' ? 'conversation-chat' : 'computer-assistant';
  let appendTail = Promise.resolve();

  async function appendEvent() {
    state.count++;
    let next = injection;
    if (persistent) {
      next = conversationEvent('agent.turn_completed', `turn-${state.count}`);
    }
    await appendInjection(current, next);
    state.injectedAt = performance.now();
    injected.resolve();
  }

  async function* readWithEvent(...args: Parameters<typeof readStream>) {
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
async function stopReason(current: Fixture) {
  const records = await history(current.nats.store, 'view-*', 'test');
  function stopped(row: (typeof records)[number]) {
    return row.event.type === 'computer.view_stopped';
  }
  const stop = records.find(stopped);
  const data = z.object({ reason: z.string() }).optional().parse(stop?.event.data);
  return data?.reason;
}
async function expectNoRefusal(current: Fixture) {
  const records = await history(current.nats.store, 'view-*', 'test');
  function refused(row: (typeof records)[number]) {
    return row.event.type === 'computer.view_refused';
  }
  expect(records.some(refused)).toBe(false);
}
async function expectStaysOpen(current: Fixture, observed: ObservedViewer, appendedAt: number) {
  function validAfterAppend(entry: (typeof observed.notices)[number]) {
    return entry.at >= appendedAt + 2500 && entry.notice.lease === 'valid';
  }
  function renewed() {
    return observed.notices.some(validAfterAppend);
  }
  await until(renewed, 5000);
  expect(observed.viewer.readyState).toBe(WebSocket.OPEN);
  expect(observed.result()).toBeUndefined();
  expect(await stopReason(current)).toBeUndefined();
}
async function expectRevoked(current: Fixture, observed: ObservedViewer, appendedAt: number,
  label: string) {
  const closed = await observed.closed;
  expect(closed.code).toBe(4003);
  expect(closed.reason).toBe('access_changed');
  const elapsed = closed.at - appendedAt;
  expect(elapsed).toBeLessThan(2000);
  async function stopped() {
    return await stopReason(current) !== undefined;
  }
  await until(stopped);
  expect(await stopReason(current)).toBe('access_changed');
  console.info(`Revocation ${label}: ${Math.round(elapsed)} ms`);
  return closed;
}
async function keepsViewerOpen(injection: Injection, point: InjectionPoint) {
  const current = await createFixture();
  const observed = await startViewer(current);
  const armed = armInjection(current, point, injection);
  await armed.injected;
  await expectStaysOpen(current, observed, armed.state.injectedAt);
  return { observed, appendedAt: armed.state.injectedAt };
}
async function keepsChatActivityOpen(type: string) {
  const result = await keepsViewerOpen(conversationEvent(type), 'computer read');
  if (!type.startsWith('participant.')) {
    function pausedAfterActivity(entry: (typeof result.observed.notices)[number]) {
      return entry.at > result.appendedAt && entry.notice.lease === 'paused';
    }
    expect(result.observed.notices.some(pausedAfterActivity)).toBe(false);
  }
}
async function keepsRoleChangeOpen() {
  const details = { memberId: 'alice', newRole: 'admin', changedBy: 'owner' };
  const injection = eventInjection('member-alice', 'member.role_changed', details, true);
  await keepsViewerOpen(injection, 'chat creation read');
}
function chatActivityTests() {
  it.each(activityTypes)('%s during the computer read keeps the viewer open',
    keepsChatActivityOpen, 30_000);
  it('a member role change that keeps access keeps alice viewing', keepsRoleChangeOpen, 30_000);
}
describe('chat activity during an access check', chatActivityTests);

async function admitsDuringActivity() {
  const current = await createFixture();
  const injection = conversationEvent('agent.turn_completed');
  const armed = armInjection(current, 'computer read', injection);
  const response = await admission(current);
  await armed.injected;
  expect(response.statusCode).toBe(200);
  expect(liveViewAdmissionSchema.parse(response.json()).ticket).toEqual(expect.any(String));
  await expectNoRefusal(current);
}
async function opensDuringActivity() {
  const current = await createFixture();
  const admitted = await admit(current);
  const injection = conversationEvent('agent.turn_completed');
  armInjection(current, 'chat creation read', injection);
  const viewer = connect(admitted);
  await once(viewer, 'open');
  const records = await history(current.nats.store, 'view-*', 'test');
  function started(row: (typeof records)[number]) {
    return row.event.type === 'computer.view_started';
  }
  expect(records.some(started)).toBe(true);
  await expectNoRefusal(current);
}
async function keepsFirstCheckOpen() {
  const current = await createFixture();
  const admitted = await admit(current);
  const injection = conversationEvent('agent.turn_completed');
  const armed = armInjection(current, 'chat creation read', injection, 1);
  const viewer = connect(admitted);
  const observed = observeViewer(viewer);
  await armed.injected;
  await expectStaysOpen(current, observed, armed.state.injectedAt);
}
function openingTests() {
  it('a turn report inside the admission check still issues a ticket', admitsDuringActivity, 30_000);
  it('a turn report inside the upgrade check still opens the socket', opensDuringActivity, 30_000);
  it('a turn report inside the first lease check keeps the socket', keepsFirstCheckOpen, 30_000);
}
describe('opening the viewer while chat activity lands', openingTests);

function revocation(type: string) {
  if (type === 'member.removed') {
    const overrides = { memberId: 'alice' };
    return eventInjection('member-alice', type, overrides);
  }
  const details: Record<string, string> = { conversationId: 'chat' };
  if (type === 'participant.removed') {
    details['participantId'] = 'alice';
  }
  let subject = 'conversation-chat';
  if (type === 'participant.removed' || type === 'conversation.closed') {
    subject = 'participation-chat';
  }
  return eventInjection(subject, type, details);
}
const revocationCases: { type: string; point: InjectionPoint }[] = [];
for (const type of ['participant.removed', 'conversation.closed', 'member.removed']) {
  for (const point of injectionPoints) {
    const testCase = { type, point };
    revocationCases.push(testCase);
  }
}
async function closesRevocation(testCase: (typeof revocationCases)[number]) {
  const current = await createFixture();
  const observed = await startViewer(current);
  const injection = revocation(testCase.type);
  const armed = armInjection(current, testCase.point, injection);
  await armed.injected;
  const label = `${testCase.type} / ${testCase.point}`;
  await expectRevoked(current, observed, armed.state.injectedAt, label);
}
async function closesDuringContinuousActivity(revokedType: string) {
  const current = await createFixture();
  const observed = await startViewer(current);
  const injection = conversationEvent('agent.turn_completed');
  const armed = armInjection(current, 'computer read', injection, 0, true);
  await armed.injected;
  await delay(1000);
  expect(observed.viewer.readyState).toBe(WebSocket.OPEN);
  const revoked = revocation(revokedType);
  await appendInjection(current, revoked);
  const revokedAt = performance.now();
  await expectRevoked(current, observed, revokedAt, `${revokedType} / continuous activity`);
}
async function refusesRevokedUpgrade() {
  const current = await createFixture();
  const admitted = await admit(current);
  const injection = revocation('participant.removed');
  const injectionState = armInjection(current, 'chat creation read', injection);
  const viewer = connect(admitted);
  const result = Promise.withResolvers<number>();
  function refused(_request: ClientRequest, response: IncomingMessage) {
    result.resolve(response.statusCode ?? 0);
    response.resume();
    viewer.terminate();
  }
  function opened() {
    result.resolve(101);
  }
  viewer.once('unexpected-response', refused);
  viewer.once('open', opened);
  await injectionState.injected;
  const status = await result.promise;
  expect(status).toBe(403);
  const records = await history(current.nats.store, 'view-*', 'test');
  function upgradeRefused(row: (typeof records)[number]) {
    if (row.event.type !== 'computer.view_refused') {
      return false;
    }
    const data = z.object({ reason: z.string() }).parse(row.event.data);
    return data.reason === 'upgrade';
  }
  expect(records.some(upgradeRefused)).toBe(true);
}
function revocationTests() {
  it.each(revocationCases)('$type at $point closes within 2,000 ms', closesRevocation, 30_000);
  it.each(['participant.removed', 'member.removed'])(
    'closes within 2,000 ms for %s while every check sees chat activity',
    closesDuringContinuousActivity, 30_000);
  it('refuses the upgrade when the participant is removed during its chat check',
    refusesRevokedUpgrade, 30_000);
}
describe('real revocations during an access check still close the viewer', revocationTests);

async function closesRemovedMemberBeforeSlowDesktopRead(laterInvitation: boolean) {
  const readable = new PassThrough();
  function openStreamingDesktop() {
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
  function recordFrame(bytes: Buffer, binary: boolean) {
    if (binary && bytes.equals(frame)) {
      frameTimes.push(performance.now());
    }
  }
  function sendFrame() {
    if (!readable.destroyed) {
      readable.write(frame);
    }
  }
  function hasFrame() {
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
  async function* slowDesktopRead(...args: Parameters<typeof readStream>) {
    if (args[0] === 'computer-assistant') {
      desktopReadStarted.resolve();
      await releaseDesktopRead.promise;
      throw new Error('Slow desktop read ended');
    }
    yield* readStream(...args);
  }
  try {
    await until(hasFrame);
    vi.spyOn(current.nats.store, 'readStream').mockImplementation(slowDesktopRead);
    await desktopReadStarted.promise;
    const revokedAt = performance.now();
    await remove();
    const removalSequence = await current.nats.reader.head('member-alice');
    const removal = await current.nats.reader.readEvent(removalSequence);
    expect(removal.event).toMatchObject({
      type: 'member.removed', subject: 'member-alice', data: { memberId: 'alice' },
    });
    if (laterInvitation) {
      const invitation = {
        memberId: 'alice', invitationId: 'later-invite', email: 'a@example.test',
        role: 'member', invitedBy: 'owner',
      };
      const invited = eventInjection('member-alice', 'member.invited', invitation);
      await appendInjection(current, invited);
    }
    await delay(2000);
    expect(observed.result(), 'Removal must close the viewer within two seconds').toBeDefined();
    // Keep sending frames so the test proves the server stops desktop bytes after removal.
    expect(frameTimes.at(-1)).toBeLessThan(revokedAt + 1500);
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

async function checksUnprojectedActivityOnce() {
  const current = await createFixture();
  const events = [];
  for (let index = 0; index < 100; index++) {
    const details = { conversationId: 'chat', turnId: `older-turn-${index}` };
    const event = envelope('test', 'conversation-chat', 'agent.turn_completed', details);
    events.push(event);
  }
  await current.nats.seed(events);
  const readStream = current.nats.store.readStream.bind(current.nats.store);
  let conversationRows = 0;
  async function* countConversationRows(...args: Parameters<typeof readStream>) {
    for await (const row of readStream(...args)) {
      if (args[0] === 'conversation-chat') {
        conversationRows++;
      }
      yield row;
    }
  }
  vi.spyOn(current.nats.store, 'readStream').mockImplementation(countConversationRows);
  const options = {
    store: current.nats.store, db: current.db, silo: 'test', binding: current.binding,
  };
  await viewAccess(options, 'alice', 'chat');
  expect(conversationRows).toBe(1);
  for (let attempt = 0; attempt < 3; attempt++) {
    conversationRows = 0;
    await viewAccess(options, 'alice', 'chat');
    expect(conversationRows).toBe(1);
  }
  await appendInjection(current, revocation('conversation.closed'));
  await appendInjection(current, conversationEvent('agent.turn_completed'));
  await expect(viewAccess(options, 'alice', 'chat')).rejects.toBeInstanceOf(ViewAccessRefused);
}
it('skips unprojected chat activity and still finds a later close',
  checksUnprojectedActivityOnce, 30_000);

async function publicCloseEndsOnlyItsViewer() {
  const current = await createFixture();
  await current.append('conversation-other', 'conversation.created', {
    conversationId: 'other', assistantId: 'assistant', createdBy: 'alice',
    mode: 'agent_session',
  }, true);
  await current.runner.run(conversations);
  const first = await startViewer(current);
  const headers = requestHeaders(current);
  const ticketReply = await current.app.inject({ method: 'POST',
    url: '/api/conversations/other/view', headers });
  expect(ticketReply.statusCode).toBe(200);
  const ticket = liveViewAdmissionSchema.parse(ticketReply.json()).ticket;
  const address = current.app.server.address();
  if (!address || typeof address === 'string') throw new Error('Viewer address missing');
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
    await expect(viewAccess(access, 'alice', 'chat')).resolves.toBeDefined();
    expect(first.viewer.readyState).toBe(WebSocket.OPEN);
    expect(second.readyState).toBe(WebSocket.OPEN);
    await current.runner.run(conversations);
    const closed = await current.app.inject({ method: 'POST',
      url: '/api/conversations/chat/close', headers, payload: { id: 'public-close' } });
    expect(closed.statusCode).toBe(200);
    const closedAt = performance.now();
    await current.runner.run(conversations);
    await expectRevoked(current, first, closedAt, 'public close');
    await delay(1600);
    expect(second.readyState).toBe(WebSocket.OPEN);
    expect(other.result()).toBeUndefined();
  } finally {
    second.terminate();
  }
}
it('keeps a busy chat readable and ends only its viewer after public close',
  publicCloseEndsOnlyItsViewer, 30_000);

async function refusesRemovedMemberTickets() {
  const current = await createFixture();
  const admitted = await admit(current);
  await appendInjection(current, revocation('member.removed'));
  const invitation = {
    memberId: 'alice', invitationId: 'later-invite', email: 'a@example.test',
    role: 'member', invitedBy: 'owner',
  };
  const invited = eventInjection('member-alice', 'member.invited', invitation);
  await appendInjection(current, invited);
  const response = await admission(current);
  expect(response.statusCode).toBe(403);
  const viewer = connect(admitted);
  const rejected = Promise.withResolvers<number>();
  function refuseUpgrade(_request: ClientRequest, upgrade: IncomingMessage) {
    rejected.resolve(upgrade.statusCode ?? 0);
    upgrade.resume();
    viewer.terminate();
  }
  function acceptUpgrade() {
    rejected.resolve(101);
  }
  viewer.once('unexpected-response', refuseUpgrade);
  viewer.once('open', acceptUpgrade);
  expect(await rejected.promise).toBe(403);
}
it('refuses new tickets and old ticket upgrades after removal followed by an invitation',
  refusesRemovedMemberTickets, 30_000);
async function keepsViewerDuringControlIntent() {
  const data = { assistantId: 'assistant', computerId: 'desktop', generation: 1,
    podUid: 'fixture', conversationId: 'chat', requesterId: 'alice',
    requesterEventId: 'message', takeoverId: 'control', leaseId: 'control',
    reason: 'requester_requested', affectedTurnIds: [] };
  const injection = eventInjection('computer-assistant', 'takeover.requested', data, false);
  await keepsViewerOpen(injection, 'computer read');
}
it('keeps viewer delivery open when control intent arrives during access',
  keepsViewerDuringControlIntent, 30_000);
