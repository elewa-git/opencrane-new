/** @file Check the saved approval signals sent to a Computer and the effect of takeover. */

import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { once } from 'node:events';

import { beforeEach, afterEach, expect, it, vi } from 'vitest';
import { WebSocket, WebSocketServer, type RawData } from 'ws';

import type { EventPayload } from '@opencrane/events-definitions/types';
import { parseEventByType } from '@opencrane/events/parse';
import { catalogueDigest } from '@opencrane/events-tools-revisions';
import { natsFixture } from '@opencrane/event-store/testing';
import { readApproval, decideApproval } from '@opencrane/models/approvals';
import { envelope } from '@opencrane/event-store/model-event';
import { history } from '@opencrane/event-store/event-history';
import { createEventStore } from '@opencrane/event-store/jetstream';
import { messageObjectSchema } from '@opencrane/protocol-json';
import type { AppendCommand, AppendResult, StoredEvent } from '@opencrane/event-store/contract';

import { shortDuplicateWindowFixture, waitForDuplicateWindow }
  from '../../../support/process/events/duplicate-window.ts';
import { bridgeApprovals } from '../../../../src/chat/approvals/bridge-approvals.ts';
import { firstConnection } from '../../../support/sockets/first-connection.ts';
import { readSocketMessage } from '../../../support/sockets/socket-inbox.ts';
import {
  AccessRole, ActorId, MessageField, SessionFrame, SharedEvent, WorkStatus,
} from '../../examples.ts';
import { AuditEvent, AuditOutcome, Decision } from '../../../audit/choices.ts';

const waitingFrame = 'approval_waiting';
const settlementFrame = 'approval_settled';
const noAccount = 'none';
const testAssistant = 'assistant';
const approvalReference = 'approvalId';
const unrelated = 'other';
const denied = 'denied';
const approved = 'approved';
const rejected = 'rejected';
const uncertain = 'outcome_unknown';
const usedApproval = 'approval_used';
const tryAgain = 'retry';
const stopRequest = 'stop';
const cancelled = 'cancelled';
const expired = 'expired';
const takeoverRequested = 'requester_requested';
const controlTaken = 'takeover';
const turnStopped = 'turn_stopped';
const unavailable = 'unavailable';
const cancelledEvent = 'approval.cancelled';
const approvalUsed = 'approval.used';
const approvalDecided = 'approval.decided';
const approvalExpired = 'approval.expired';
const approvalRequested = 'tool.approval_requested';
const approvalRetry = 'approval.retry_requested';
const turnStopRequested = 'agent.turn_stop_requested';
const controlRequested = 'takeover.requested';
const toolHistory = 'mcp-fixture';
const computerHistory = 'computer-assistant';
const chatHistory = 'conversation-chat';
const requested = 'requested';
const permissionRefused = 'connection_refused';

const approvalLength = 64;
const maxWaits = 64;
const firstBackoffMs = 1000;
const secondBackoffMs = 3000;
const catalogueLifetimeMs = 300_000;
const approvalLifetimeMs = 60_000;


let nats: Awaited<ReturnType<typeof natsFixture>>;
const approvalId = 'a'.repeat(approvalLength);
const request = {
  approvalId, assistantId: testAssistant, conversationId: 'chat', turnId: 'turn',
  requesterId: ActorId.Alice, tool: 'write', serverId: 'fixture', connectionId: 'installed',
  toolRevision: approvalId, schemaDigest: approvalId, profile: noAccount, policySequence: 0,
  digestVersion: 'lossless-json-v1', argumentsDigest: approvalId,
  expiresAt: '2099-01-01T00:00:00.000Z', stepUp: false,
  review: 'Saved conversation prose', reviewDigest: approvalId,
};
const waiting = { type: waitingFrame, approvalId, conversationId: 'chat', turnId: 'turn' };

/** Start an isolated event store with a short duplicate detection window. */
async function setup()
{
  nats = await shortDuplicateWindowFixture();
}

/** Release the store and restore unmodified history reads after each case. */
async function cleanup()
{
  vi.restoreAllMocks();
  await nats.close();
}
beforeEach(setup);
afterEach(cleanup);

/** Save an approval or related change at the current stream position. */
async function append(subject: string, type: string, data: EventPayload)
{
  const expectedSequence = await nats.store.head(subject);
  const event = envelope('test', subject, type, data);
  const command = { event, expectedSequence };
  assert.equal((await nats.store.append(command)).status, WorkStatus.Appended);
}

/** Create a held request with the selected identity and expiry. */
async function seedRequest(overrides: Partial<typeof request> = {})
{
  await append(`approval-${approvalId}`, approvalRequested, { ...request, ...overrides });
}

/** Start the original turn and publish the tool before requesting permission. */
async function seedLiveTurn()
{
  await append(chatHistory, SharedEvent.TurnStarted, {
    conversationId: 'chat', turnId: 'turn', assistantId: testAssistant, threadId: 'thread',
  });
  const checked = new Date();
  const expiry = new Date(checked.getTime() + catalogueLifetimeMs);
  const checkedAt = checked.toISOString();
  const expiresAt = expiry.toISOString();
  await append(toolHistory, 'mcp.server_discovered', {
    checkedAt, expiresAt,
    serverId: 'fixture', connectionId: 'installed', accountMode: noAccount,
    schemaDigest: catalogueDigest([]), toolCount: 0, tools: [],
  });
  await append(toolHistory, 'mcp.server_published', {
    serverId: 'fixture', publishedBy: ActorId.Alice,
  });
  return nats.store.head(toolHistory);
}

/** Record each approval reply sent to a Computer without opening a socket. */
function watcher(assistantId: string = testAssistant)
{
  const send = vi.fn<(data: string | number | object) => void>();
  const socket: { readyState: WebSocket['readyState']; send: typeof send } = {
    readyState: WebSocket.OPEN, send,
  };
  const source = { store: nats.store, silo: 'test' };
  const approvals = bridgeApprovals(source, assistantId, socket);
  return { approvals, send, socket };
}

/** Read the current position and wait for all pending approval checks. */
async function poll(approvals: ReturnType<typeof bridgeApprovals>)
{
  approvals.poll(await nats.store.head());
  await approvals.settled();
}

/** Refuse a signal that belongs to a different approval or assistant. */
async function ignoresWrongBinding(field: string)
{
  await seedRequest({ [field]: field === approvalReference ? 'b'.repeat(approvalLength) : unrelated });
  const { approvals, send } = watcher();
  const head = await nats.store.head();
  assert.equal(approvals.receive(waiting), true);
  await poll(approvals);
  const sendCheck = expect(send);
  sendCheck.not.toHaveBeenCalled();
  assert.equal(approvals.size, 0);
  assert.equal(await nats.store.head(), head);
}

it.each(['assistantId', 'conversationId', 'turnId', approvalReference])(
  'ignores a waiting signal with the wrong %s without changing events', ignoresWrongBinding,
);

/** Keep malformed identifiers out of the waiting list. */
function ignoresInvalidId(id: string)
{
  const { approvals } = watcher();
  assert.equal(approvals.receive({ ...waiting, approvalId: id }), true);
  assert.equal(approvals.size, 0);
}

it.each(['short', 'g'.repeat(approvalLength), 'A'.repeat(approvalLength)])(
  'ignores invalid approval id %s', ignoresInvalidId,
);

/** Deliver one reply for each connection even when a signal is repeated. */
async function sendsSavedState(state: string)
{
  const policySequence = await seedLiveTurn();
  await seedRequest({ policySequence });
  let type = `approval.${state}`;
  let data: EventPayload = { approvalId };
  if (state === denied || state === approved) {
    type = approvalDecided;
    data = { approvalId, decidedBy: ActorId.Alice, decision: state === approved ? approved : rejected };
  }
  if (state === uncertain) {
    type = approvalUsed;
    data = { approvalId, permitId: 'permit' };
  }
  await append(`approval-${approvalId}`, type, data);
  const first = watcher();
  first.approvals.receive(waiting);
  first.approvals.receive(waiting);
  await poll(first.approvals);
  await poll(first.approvals);
  assert.equal(first.send.mock.calls.length, 1);
  const sendCheck = expect(first.send);
  sendCheck.toHaveBeenCalledWith(JSON.stringify({
    type: settlementFrame, approvalId, state,
  }));
  const second = watcher();
  second.approvals.receive(waiting);
  await poll(second.approvals);
  assert.equal(second.send.mock.calls.length, 1);
}

it.each([approved, denied, expired, cancelled, uncertain])(
  'sends the saved %s state once, including after reconnect', sendsSavedState,
);

/** Wake a retained call only after evidence confirms it was never dispatched. */
async function wakesRetainedCallAfterSavedRetry()
{
  await seedRequest({ policySequence: await seedLiveTurn() });
  const { approvals, send } = watcher();
  approvals.receive(waiting);
  await poll(approvals);
  await append(`approval-${approvalId}`, approvalDecided, {
    approvalId, decidedBy: ActorId.Alice, decision: approved,
  });
  await append(`approval-${approvalId}`, approvalUsed, {
    approvalId, permitId: '00000000-0000-4000-8000-000000000001',
  });
  const permitId = '00000000-0000-4000-8000-000000000001';
  const decision = envelope('test', `decision-${permitId}`, AuditEvent.DecisionRecorded, {
    requestId: permitId, permitId, route: 'mcp', outcome: Decision.Allow,
    reason: usedApproval, contextDigest: 'b'.repeat(approvalLength),
    callId: 'original-call', logicalRequestId: approvalId, serverId: 'fixture',
    toolName: 'write', requesterId: ActorId.Alice, assistantId: testAssistant,
    conversationId: 'chat', turnId: 'turn',
  });
  decision.correlation.approval = approvalId;
  assert.equal((await nats.store.append({ event: decision, expectedSequence: 0 })).status,
    WorkStatus.Appended);
  await append(`decision-${permitId}`, SharedEvent.DispatchRecorded, {
    conversationId: 'chat', turnId: 'turn', callId: 'original-call',
    serverId: 'fixture', toolName: 'write', requestId: permitId,
    logicalRequestId: approvalId, approvalId,
    startedAt: new Date().toISOString(), durationMs: 1,
    outcome: AuditOutcome.NotDispatched, evidence: permissionRefused,
  });
  await poll(approvals);
  const sendCheck = expect(send);
  sendCheck.toHaveBeenCalledWith(JSON.stringify({
    type: settlementFrame, approvalId, state: uncertain,
  }));
  const subject = `approval-${approvalId}`;
  const expectedSequence = await nats.store.head(subject);
  const retry = envelope('test', subject, approvalRetry, { approvalId });
  retry.source = 'opencrane-server';
  retry.principal = { kind: MessageField.Human, id: ActorId.Alice };
  assert.equal((await nats.store.append({ event: retry, expectedSequence })).status, WorkStatus.Appended);
  await poll(approvals);
  const sendCheckAgain = expect(send);
  sendCheckAgain.toHaveBeenCalledWith(JSON.stringify({
    type: settlementFrame, approvalId, state: tryAgain,
  }));
  assert.equal(approvals.size, 0);
}

it('keeps watching an uncertain call and wakes its held response after saved retry',
  wakesRetainedCallAfterSavedRetry);

/** Keep the waiting call blocked when the result of an earlier attempt is uncertain. */
async function refusesRetryWithoutSavedDispatchProof()
{
  await seedRequest({ policySequence: await seedLiveTurn() });
  await append(`approval-${approvalId}`, approvalDecided, {
    approvalId, decidedBy: ActorId.Alice, decision: approved,
  });
  await append(`approval-${approvalId}`, approvalUsed, {
    approvalId, permitId: '00000000-0000-4000-8000-000000000001',
  });
  const subject = `approval-${approvalId}`;
  const expectedSequence = await nats.store.head(subject);
  const retry = envelope('test', subject, approvalRetry, { approvalId });
  retry.source = 'opencrane-server';
  retry.principal = { kind: MessageField.Human, id: ActorId.Alice };
  assert.equal((await nats.store.append({ event: retry, expectedSequence })).status, WorkStatus.Appended);
  const { approvals, send } = watcher();
  approvals.receive(waiting);
  await poll(approvals);
  const sendCheck = expect(send);
  sendCheck.not.toHaveBeenCalled();
  assert.equal(approvals.size, 0);
}

it('never wakes a replacement from a retry event without saved non-dispatch proof',
  refusesRetryWithoutSavedDispatchProof);

/** Recheck a held request when a stop or other conversation change arrives. */
async function checksChangedConversation(subject: string)
{
  await seedRequest({ policySequence: await seedLiveTurn() });
  const { approvals, send } = watcher();
  approvals.receive(waiting);
  await poll(approvals);
  const sendCheck = expect(send);
  sendCheck.not.toHaveBeenCalled();
  const read = vi.spyOn(nats.store, 'readStream');
  await poll(approvals);
  const readCheck = expect(read);
  readCheck.not.toHaveBeenCalled();
  if (subject === stopRequest) {
    await append(chatHistory, turnStopRequested, {
      conversationId: 'chat', turnId: 'turn', requestedBy: ActorId.Alice,
    });
  } else {
    await append(subject, 'conversation.closed', { conversationId: 'chat', closedBy: ActorId.Alice });
  }
  await poll(approvals);
  const sendCheckAgain = expect(send);
  sendCheckAgain.toHaveBeenCalledWith(JSON.stringify({
    type: settlementFrame, approvalId, state: cancelled,
  }));
}

it.each([stopRequest, chatHistory, 'participation-chat'])(
  'reads only changed streams and cancels after %s', checksChangedConversation);

/** Keep the original watch and check again after a temporary read failure. */
async function retriesFailedRead()
{
  await seedRequest({ policySequence: await seedLiveTurn() });
  const { approvals, send } = watcher();
  approvals.receive(waiting);
  await poll(approvals);
  await append(`approval-${approvalId}`, approvalDecided, {
    approvalId, decidedBy: ActorId.Alice, decision: rejected,
  });
  const read = vi.spyOn(nats.store, 'readStream');
  read.mockImplementationOnce(failedRead);
  vi.useFakeTimers({ toFake: ['Date'] });
  try {
    const failedAt = Date.now();
    await poll(approvals);
    const sendCheck = expect(send);
    sendCheck.not.toHaveBeenCalled();
    read.mockClear();
    await poll(approvals);
    const readCheck = expect(read);
    readCheck.not.toHaveBeenCalled();
    vi.setSystemTime(failedAt + 1000);
    await poll(approvals);
    assert.equal(send.mock.calls.length, 1);
  } finally {
    vi.useRealTimers();
  }
}

it('wakes when an approval changes and retries a failed read without another event',
  retriesFailedRead);

/** Expire an outstanding request without requiring another saved event. */
async function checksExpiry()
{
  const expiresAt = new Date(Date.now() + approvalLifetimeMs).toISOString();
  await seedRequest({ expiresAt, policySequence: await seedLiveTurn() });
  const { approvals, send } = watcher();
  approvals.receive(waiting);
  await poll(approvals);
  vi.useFakeTimers({ toFake: ['Date'] });
  try {
    vi.setSystemTime(Date.parse(expiresAt));
    await poll(approvals);
    const sendCheck = expect(send);
    sendCheck.toHaveBeenCalledWith(JSON.stringify({
      type: settlementFrame, approvalId, state: expired,
    }));
  } finally {
    vi.useRealTimers();
  }
}

it('expires a requested approval without any new event',
  checksExpiry);

/** Give each pending request a distinct identifier of the required length. */
function exampleId(index: number)
{
  const hex = index.toString(16);
  return hex.padStart(approvalLength, '0');
}

/** Recover the space held by an uncertain result at its original expiry. */
async function releasesExpiredUncertainWatch()
{
  const expiresAt = new Date(Date.now() + approvalLifetimeMs).toISOString();
  await seedRequest({ expiresAt, policySequence: await seedLiveTurn() });
  await append(`approval-${approvalId}`, approvalDecided, {
    approvalId, decidedBy: ActorId.Alice, decision: approved,
  });
  await append(`approval-${approvalId}`, approvalUsed, {
    approvalId, permitId: '00000000-0000-4000-8000-000000000001',
  });
  const { approvals, send } = watcher();
  approvals.receive(waiting);
  await poll(approvals);
  assert.equal(approvals.size, 1);
  const sendReceipt = expect(send);
  sendReceipt.toHaveBeenCalledExactlyOnceWith(JSON.stringify({
    type: settlementFrame, approvalId, state: uncertain,
  }));
  vi.useFakeTimers({ toFake: ['Date'] });
  try {
    vi.setSystemTime(Date.parse(expiresAt));
    await poll(approvals);
    assert.equal(approvals.size, 0);
    assert.equal(send.mock.calls.length, 1);
    const read = vi.spyOn(nats.store, 'readStream');
    await poll(approvals);
    const readCheck = expect(read);
    readCheck.not.toHaveBeenCalled();
    for (let index = 0; index < maxWaits; index++) {
      const nextId = exampleId(index);
      approvals.receive({ ...waiting, approvalId: nextId });
    }
    assert.equal(approvals.size, maxWaits);
  } finally {
    vi.useRealTimers();
  }
}

it('releases an uncertain watch at its original expiry and recovers capacity',
  releasesExpiredUncertainWatch);

/** Keep other waiting calls responsive while one history read is blocked. */
async function checksIndependentReads()
{
  await seedRequest();
  await append(`approval-${approvalId}`, cancelledEvent, { approvalId });
  const { approvals, send } = watcher();
  const blocked = 'b'.repeat(approvalLength);
  const gate = Promise.withResolvers<number>();
  const head = nats.store.head.bind(nats.store);

  /** Hold only the targeted approval history open. */
  function readHead(subject?: string, deadline?: number)
  {
    if (subject === `approval-${blocked}`)
      return gate.promise;
    return head(subject, deadline);
  }
  const reads = vi.spyOn(nats.store, 'head');
  reads.mockImplementation(readHead);
  approvals.receive({ ...waiting, approvalId: blocked });
  approvals.receive(waiting);
  approvals.poll(await nats.store.head());
  approvals.receive({ ...waiting, approvalId: blocked });
  approvals.poll(await nats.store.head());
  try {
    const { until } = await import('@opencrane/authz/testing');

    /** Detect delivery of the independent reply. */
    function replied()
    {
      return send.mock.calls.length === 1;
    }
    await until(replied);
    const blockedCalls = reads.mock.calls.filter(isBlockedCall);
    assert.equal(blockedCalls.length, 1);
  } finally {
    gate.resolve(0);
    await approvals.settled();
  }

  /** Count requests for the blocked approval separately. */
  function isBlockedCall(call: Parameters<typeof nats.store.head>)
  {
    return call[0] === `approval-${blocked}`;
  }
}

it('does not wait for one approval before checking another, or start two reads for one',
  checksIndependentReads);

/** Reject excess requests and discard watches after the socket closes. */
async function boundsWaitingEntries()
{
  const { approvals, socket, send } = watcher();
  assert.equal(approvals.receive({ ...waiting, state: approved }), true);
  assert.equal(approvals.receive({ type: SharedEvent.TurnStarted }), false);
  assert.equal(approvals.size, 0);
  for (let index = 0; index <= maxWaits; index++) {
    const id = exampleId(index);
    approvals.receive({ ...waiting, approvalId: id });
  }
  assert.equal(approvals.size, maxWaits);
  socket.readyState = WebSocket.CLOSED;
  await poll(approvals);
  assert.equal(approvals.size, 0);
  const refusal = {
    type: settlementFrame, approvalId: '40'.padStart(approvalLength, '0'), state: uncertain,
  };
  const sendReceipt = expect(send);
  sendReceipt.toHaveBeenCalledExactlyOnceWith(JSON.stringify(refusal));
}

it('bounds waiting entries, refuses unknown fields and forgets a closed link',
  boundsWaitingEntries);

/** Check the actual resume and settlement messages over a loopback connection. */
async function acceptsSocketSignals()
{
  const { connectBridge } = await import('../../../../src/chat/bridge.ts');
  const server = createServer();
  const wss = new WebSocketServer({ server });
  const resume = Promise.withResolvers<RawData>();

  /** Listen for the resume frame immediately after accepting the Computer. */
  function captureResume(socket: WebSocket)
  {
    socket.once('message', resume.resolve);
  }
  wss.once('connection', captureResume);
  const connected = firstConnection(wss);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  if (!address || typeof address === 'string')
    throw new Error('No port');
  const input = { url: `ws://127.0.0.1:${address.port}`, computerId: 'computer',
    assistantId: testAssistant, bearer: 'local-test' };

  const options = { silo: 'test', store: nats.store };
  const link = await connectBridge(options, input);
  const socket = await connected;
  assert.ok(socket instanceof WebSocket);
  try {
    const first = await resume.promise;
    if (!Buffer.isBuffer(first))
      throw new Error('Expected a resume message');
    const frame = readSocketMessage(first, messageObjectSchema);
    const expectedResume = { type: SessionFrame.Resume, since: 0, approvalWaiting: true };
    const frameCheck = expect(frame);
    frameCheck.toEqual(expectedResume);
    await seedRequest();
    await append(`approval-${approvalId}`, cancelledEvent, { approvalId });
    const head = await nats.store.head();
    const { until } = await import('@opencrane/authz/testing');

    /** Wait for the expected Computer message before proceeding. */
    function received()
    {
      return link.approvals.size === 1;
    }
    socket.send(JSON.stringify(waiting));
    await until(received);
    const reply = nextMessage(socket);
    await poll(link.approvals);
    const raw = await reply;
    if (!Buffer.isBuffer(raw))
      throw new Error('Expected a socket message');
    const parseCheck = expect(readSocketMessage(raw, messageObjectSchema));
    parseCheck.toEqual({
      type: settlementFrame, approvalId, state: cancelled,
    });
    assert.equal(await nats.store.head(), head);
    assert.equal(link.rejection, undefined);
    assert.equal(link.socket.readyState, WebSocket.OPEN);
  } finally {
    link.socket.terminate();
    socket.terminate();
    await link.settled();

    /** Wait for the WebSocket server to release its connection. */
    function close(resolve: () => void)
    {
      wss.close(resolve);
    }
    await new Promise<void>(close);
    server.close();
  }
}

it('accepts signals through the socket without storing reports or closing the link',
  acceptsSocketSignals);

/** Wait for a single message and remove the unused listener on success or failure. */
function nextMessage(socket: WebSocket)
{
  const message = Promise.withResolvers<RawData>();

  /** Wait for the expected Computer message before proceeding. */
  function received(data: RawData)
  {
    socket.off('error', failed);
    message.resolve(data);
  }

  /** Reject the waiting reader if the socket fails first. */
  function failed(cause: Error)
  {
    socket.off('message', received);
    message.reject(cause);
  }

  socket.once('message', received);
  socket.once('error', failed);
  return message.promise;
}

/** Simulate a temporary store failure before any events have been delivered. */
async function* failedRead(): AsyncGenerator<never>
{
  yield* [];
  await Promise.resolve();
  throw new Error('Read unavailable');
}

/** Refuse an absent approval once without appending an event. */
async function refusesMissingRequest()
{
  const { approvals, send } = watcher();
  const position = await nats.store.head();
  approvals.receive(waiting);
  await poll(approvals);
  assert.equal(approvals.size, 0);
  const refusal = { type: settlementFrame, approvalId, state: uncertain };
  const sendReceipt = expect(send);
  sendReceipt.toHaveBeenCalledExactlyOnceWith(JSON.stringify(refusal));
  assert.equal(await nats.store.head(), position);
  const read = vi.spyOn(nats.store, 'readStream');
  await poll(approvals);
  const readCheck = expect(read);
  readCheck.not.toHaveBeenCalled();
}

it('refuses a missing request once without writing events or retrying', refusesMissingRequest);

/** Check the retry interval before and after successive failed reads. */
async function backsOffRepeatedFailures()
{
  const policySequence = await seedLiveTurn();
  const overrides = { policySequence };
  await seedRequest(overrides);
  const { approvals, send } = watcher();
  approvals.receive(waiting);
  const read = vi.spyOn(nats.store, 'readStream');
  read.mockImplementation(failedRead);
  const timers = { toFake: ['Date' as const] };
  vi.useFakeTimers(timers);
  try {
    const startedAt = Date.now();
    await poll(approvals);
    assert.equal(read.mock.calls.length, 1);
    vi.setSystemTime(startedAt + firstBackoffMs - 1);
    await poll(approvals);
    assert.equal(read.mock.calls.length, 1);
    vi.setSystemTime(startedAt + firstBackoffMs);
    await poll(approvals);
    assert.equal(read.mock.calls.length, 2);
    vi.setSystemTime(startedAt + secondBackoffMs - 1);
    await poll(approvals);
    assert.equal(read.mock.calls.length, 2);
    vi.setSystemTime(startedAt + secondBackoffMs);
    await poll(approvals);
    assert.equal(read.mock.calls.length, 3);
    const sendCheck = expect(send);
    sendCheck.not.toHaveBeenCalled();
  } finally {
    vi.useRealTimers();
  }
}

it('backs off repeated read failures for each entry', backsOffRepeatedFailures);

/** Skip unchanged approvals until an event advances the overall position. */
async function leavesQuietEntriesUnread()
{
  const policySequence = await seedLiveTurn();
  const overrides = { policySequence };
  await seedRequest(overrides);
  const { approvals } = watcher();
  approvals.receive(waiting);
  await poll(approvals);
  const head = vi.spyOn(nats.store, 'head');
  await poll(approvals);
  const callsCheck = expect(head.mock.calls);
  callsCheck.toEqual([[]]);
  // Check positions once a new event appears, even if it concerns another stream.
  const member = {
    memberId: unrelated, email: 'other@example.test', displayName: 'Other', role: AccessRole.Member,
  };
  await append('member-other', SharedEvent.MemberJoined, member);
  head.mockClear();
  await poll(approvals);
  const headCheck = expect(head);
  headCheck.toHaveBeenCalledWith(`approval-${approvalId}`, expect.any(Number));
}

it('checks entry positions only after the overall position moves', leavesQuietEntriesUnread);

/** Cancel an approval promptly when its tool is unpublished. */
async function settlesChangedPolicy()
{
  const policySequence = await seedLiveTurn();
  const overrides = { policySequence };
  await seedRequest(overrides);
  const { approvals, send } = watcher();
  approvals.receive(waiting);
  await poll(approvals);
  const unpublished = { serverId: 'fixture', unpublishedBy: ActorId.Alice };
  await append(toolHistory, 'mcp.server_unpublished', unpublished);
  await poll(approvals);
  const settlement = { type: settlementFrame, approvalId, state: cancelled };
  const sendReceipt = expect(send);
  sendReceipt.toHaveBeenCalledExactlyOnceWith(JSON.stringify(settlement));
  const rows: StoredEvent[] = [];
  for await (const row of nats.store.readStream(`approval-${approvalId}`))
    rows.push(row);
  assert.equal(rows.at(-1)?.event.type, cancelledEvent);
}

it('cancels a held approval promptly after its tool policy changes', settlesChangedPolicy);

const takeover = { assistantId: testAssistant, computerId: 'computer', generation: 1,
  podUid: 'pod', conversationId: 'chat', requesterId: ActorId.Alice, requesterEventId: 'turn',
  takeoverId: controlTaken, leaseId: controlTaken, reason: takeoverRequested,
  affectedTurnIds: ['turn', 'second'] };

/** Save the Computer claim and active turn before testing a takeover. */
async function prepareTakeoverApproval()
{
  await append(computerHistory, SharedEvent.ComputerClaimed, {
    assistantId: testAssistant, computerId: 'computer', generation: 1, tokenId: 'token:test',
  });
  await seedRequest({ policySequence: await seedLiveTurn() });
}

/** Record which Computer generation and turns the user took over. */
async function saveTakeover(changes: Partial<typeof takeover> = {})
{
  await append(computerHistory, controlRequested, { ...takeover, ...changes });
}

/** Read the request again from the original store after changing its history. */
async function readCurrent()
{
  return readApproval(nats.store, 'test', approvalId);
}

/** Cancel the two affected approvals and keep the original cancellation dates. */
async function cancelsTwoTurns()
{
  await prepareTakeoverApproval();
  const secondId = 'b'.repeat(approvalLength);
  const original = await readCurrent();
  await append('conversation-second', SharedEvent.TurnStarted, {
    conversationId: 'second', turnId: 'second', assistantId: testAssistant,
  });
  await append(`approval-${secondId}`, approvalRequested, {
    ...original.request, approvalId: secondId, conversationId: 'second', turnId: 'second',
  });
  await append(`approval-${secondId}`, approvalDecided, {
    approvalId: secondId, decidedBy: ActorId.Alice, decision: approved,
  });
  await saveTakeover();
  for (const id of [approvalId, secondId]) {
    const current = await readApproval(nats.store, 'test', id);
    const currentCheck = expect(current);
    currentCheck.toMatchObject({ state: cancelled, cancelReason: controlTaken });
    const rows = await history(nats.store, `approval-${id}`, 'test');
    assert.equal(current.endedAt, rows.at(-1)?.event.time);
    const readApprovalCheck = expect(await readApproval(nats.store, 'test', id));
    readApprovalCheck.toEqual(current);
    assert.equal(await nats.store.head(`approval-${id}`), current.sequence);
  }
}

it('saves one dated cancellation for requested and approved waits on two affected turns',
  cancelsTwoTurns);

/** Leave grants intact when a takeover identifies another Computer or turn. */
async function keepsUnrelated(changes: Partial<typeof takeover>)
{
  await prepareTakeoverApproval();
  if ('generation' in changes) {
    await append(computerHistory, SharedEvent.ComputerReady, {
      assistantId: testAssistant, computerId: 'computer', generation: 2, podUid: 'new-pod',
    });
  }
  await saveTakeover(changes);
  const current = await readCurrent();
  assert.equal(current.state, requested);

  /** Keep the caller’s access check successful while testing the saved state. */
  async function fresh()
  {
    await Promise.resolve();
  }
  const decision = await decideApproval(nats.store, 'test', approvalId, ActorId.Alice,
    approved, true, fresh, current);
  assert.equal(decision.status, WorkStatus.Appended);
  assert.equal((await readCurrent()).state, approved);
}

it.each([{ generation: 2 }, { affectedTurnIds: [unrelated] },
  { assistantId: unrelated }, { computerId: unrelated }])(
  'keeps an approval usable when takeover does not match %j', keepsUnrelated);

/** Preserve the original outcome when a takeover follows a final decision. */
async function keepsTerminal(type: string, data: EventPayload)
{
  await prepareTakeoverApproval();
  await append(`approval-${approvalId}`, type, { approvalId, ...data });
  const before = await readCurrent();
  await saveTakeover();
  const readCurrentCheck = expect(await readCurrent());
  readCurrentCheck.toEqual(before);
}

it.each([
  [approvalUsed, { permitId: 'permit' }],
  [approvalDecided, { decidedBy: ActorId.Alice, decision: rejected }],
  [approvalExpired, {}], [cancelledEvent, { cancelReason: turnStopped }],
])('retains the saved terminal receipt for %s', keepsTerminal);

/** Keep evidence of a used permit without allowing a new attempt. */
async function keepsUsedEvidence()
{
  const permitId = '00000000-0000-4000-8000-000000000001';
  await prepareTakeoverApproval();
  await append(`approval-${approvalId}`, approvalUsed, { approvalId, permitId });
  const dispatch = { requestId: permitId, approvalId, conversationId: 'chat', turnId: 'turn',
    serverId: 'fixture', toolName: 'write', outcome: AuditOutcome.NotDispatched,
    evidence: permissionRefused, callId: 'call', logicalRequestId: approvalId,
    startedAt: new Date().toISOString(), durationMs: 0 };
  await append(`decision-${permitId}`, SharedEvent.DispatchRecorded, dispatch);
  const before = await readCurrent();
  assert.equal(before.canRetry, true);
  const evidence = await history(nats.store, `decision-${permitId}`, 'test');
  await saveTakeover();
  const readCurrentCheck = expect(await readCurrent());
  readCurrentCheck.toMatchObject({ state: uncertain,
    usedAt: before.usedAt, uses: before.uses, canRetry: false });
  const historyCheck = expect(await history(nats.store, `decision-${permitId}`, 'test'));
  historyCheck.toEqual(evidence);
}

it('keeps used approval evidence and disables an unsent retry during takeover', keepsUsedEvidence);

/** Detect a control change even if no approval history has advanced. */
async function noticesControlOnly()
{
  await prepareTakeoverApproval();
  const first = watcher();
  first.approvals.receive(waiting);
  await poll(first.approvals);
  const sendCheck = expect(first.send);
  sendCheck.not.toHaveBeenCalled();
  await saveTakeover();
  await poll(first.approvals);
  await poll(first.approvals);
  const settlement = JSON.stringify({ type: settlementFrame, approvalId, state: cancelled });
  const firstReceipt = expect(first.send);
  firstReceipt.toHaveBeenCalledExactlyOnceWith(settlement);
  const second = watcher();
  second.approvals.receive(waiting);
  await poll(second.approvals);
  const secondReceipt = expect(second.send);
  secondReceipt.toHaveBeenCalledExactlyOnceWith(settlement);
}

it('notices only computer changes and cancels the original wait after reconnect',
  noticesControlOnly);

/** Recover exactly one cancellation after a failed append or lost reply. */
async function recoversCancellation(lostReply: boolean)
{
  await prepareTakeoverApproval();
  await saveTakeover();
  const appendEvent = nats.store.append.bind(nats.store);

  /** Fail only when saving the cancellation, optionally after committing it. */
  async function failCancellation(command: AppendCommand): Promise<AppendResult>
  {
    if (!isCancellation(command))
      return appendEvent(command);
    if (lostReply)
      await appendEvent(command);
    return { status: unavailable, cause: new Error('Append unavailable') };
  }
  const fault = vi.spyOn(nats.store, 'append');
  fault.mockImplementation(failCancellation);
  const first = watcher();
  first.approvals.receive(waiting);
  await poll(first.approvals);
  const sendCheck = expect(first.send);
  sendCheck.not.toHaveBeenCalled();
  assert.equal(first.approvals.size, 1);
  fault.mockRestore();
  await waitForDuplicateWindow(nats);
  const connection = await nats.client('command');
  const restarted = await createEventStore(connection);
  const second = readApproval(restarted, 'test', approvalId);
  const third = readCurrent();
  const results = await Promise.all([second, third]);
  const responseCheck = expect(results[0]);
  responseCheck.toEqual(results[1]);
  const responseCheckAgain = expect(results[0]);
  responseCheckAgain.toMatchObject({ state: cancelled, cancelReason: controlTaken });
  const rows = await history(nats.store, `approval-${approvalId}`, 'test');
  assert.equal(rows.length, 2);
  assert.equal(results[0]?.endedAt, rows[1]?.event.time);
}

it.each([false, true])('recovers one cancellation after append failure (lost reply: %s)',
  recoversCancellation);

/** Prevent a concurrent approval from restoring a cancelled grant. */
async function racesApproval()
{
  await prepareTakeoverApproval();
  const current = await readCurrent();
  await saveTakeover();
  let cancelling = false;
  const release = Promise.withResolvers<void>();
  const appendEvent = nats.store.append.bind(nats.store);

  /** Hold the cancellation open until an approval has been attempted. */
  async function holdCancellation(command: AppendCommand)
  {
    if (isCancellation(command)) {
      cancelling = true;
      await release.promise;
    }
    return appendEvent(command);
  }
  const appendSpy = vi.spyOn(nats.store, 'append');
  appendSpy.mockImplementation(holdCancellation);
  const reading = readCurrent();
  try {

    /** Observe when the cancellation reaches the store. */
    function cancellationStarted()
    {
      return cancelling;
    }
    const cancellation = expect.poll(cancellationStarted);
    await cancellation.toBe(true);

    /** Keep the caller’s access check successful while testing the saved state. */
    async function fresh()
    {
      await Promise.resolve();
    }
    await decideApproval(nats.store, 'test', approvalId, ActorId.Alice, approved, true,
      fresh, current);
  } finally {
    release.resolve();
  }
  const readingCheck = expect(await reading);
  readingCheck.toMatchObject({ state: cancelled, cancelReason: controlTaken });
  assert.equal((await readCurrent()).state, cancelled);
}

it('cannot restore permission when Approve races a cancellation append', racesApproval);

/** Separate cancellation attempts from other writes made by the same reader. */
function isCancellation(command: AppendCommand)
{
  const parsed = parseEventByType(command.event);
  return parsed.success && parsed.event.type === cancelledEvent;
}
