/** @file Check whether conversation reads stay available while access and activity change. */

import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
import { once } from 'node:events';
import { WebSocket } from 'ws';
import { expect, it, vi } from 'vitest';

import type { EventPayload } from '@opencrane/events-definitions/types';
import { until } from '@opencrane/authz/testing';
import { wireSubject } from '@opencrane/event-store/contract';
import { conversations } from '@opencrane/projections/conversations';
import { envelope } from '@opencrane/event-store/model-event';
import { chatMessageSchema } from '@opencrane/protocol-chat-feed';
import { conversationParticipationReader } from '@opencrane/conversations/access';
import { chatChangeSchema } from '@opencrane/protocol-chat-changes';

import { attachWebSocketServer } from '../../../../src/realtime/websocket.ts';
import { completeChatWelcome } from '../../../support/onboarding/completed-welcome.ts';
import { socketInbox } from '../../../support/sockets/socket-inbox.ts';
import {
  ActorId, AccessRole, HttpMethod, SessionFrame, SharedEvent, WorkStatus, MessageField,
} from '../../examples.ts';
import {
  conversationTopic, memberRemoved, serviceTimeoutMs, removalWindowMs,
} from '../../direct/examples.ts';
import { ChatEvent, Reply } from '../../children/wire-examples.ts';
import {
  aliceMembership, nativeConsentRefused, unsupportedConsent, nativeRequestRefused,
  shellRequest, declinedRequest, toolCallFinished, toolCallStarted, fileUploaded,
  fileDelivered, ownershipSeeded, agentConversation, bobMembership,
} from '../../../support/conversations/access/examples.ts';
import { reviews } from '../../../support/conversations/access/replies.ts';
import { fixture } from '../../../support/conversations/access/installation.ts';
import {
  openChatSocket, pauseFirstHistoryRead, isReady, isRefused, isReadyOrRefused,
} from '../../../support/conversations/access/socket.ts';

const removalsAfterPermission = [
  { subject: aliceMembership, type: memberRemoved,
    data: { memberId: ActorId.Alice, removedBy: ActorId.Bob }, message: 'Active silo membership required' },
  { subject: 'participation-agent', type: ChatEvent.ParticipantRemoved,
    data: { conversationId: 'agent', participantId: ActorId.Alice, removedBy: ActorId.Bob },
    message: 'Conversation refused' },
];

/** Change access after the permission reply and require Server to check again. */
async function refusesRemovalAfterPermission(testCase: (typeof removalsAfterPermission)[number])
{
  const context = await fixture();
  try {
    await context.agentSession('agent');
    const read = conversationParticipationReader(context.options, ActorId.Alice);
    await read('agent');
    const head = context.nats.store.head.bind(context.nats.store);
    let positionReads = 0;

    /** Revoke access before Server reads the final event position. */
    async function removeBeforeFinalPosition(subject?: string, deadline?: number)
    {
      if (subject === testCase.subject) {
        positionReads++;
        if (positionReads === 2) {
          // Save the removal after OpenFGA replies, without updating its old permission.
          await context.append(testCase.subject, testCase.type, testCase.data, false);
        }
      }
      return head(subject, deadline);
    }
    const positions = vi.spyOn(context.nats.store, 'head');
    positions.mockImplementation(removeBeforeFinalPosition);
    try {
      const started = performance.now();
      const readPermission = expect(read('agent'));
      await readPermission.rejects.toThrow(testCase.message);
      assert.equal(positionReads, 2);
      assert.ok(performance.now() - started < removalWindowMs);
    } finally {
      positions.mockRestore();
    }
  } finally {
    await context.close();
  }
}
it.each(removalsAfterPermission)(
  'refuses $type after IAM replies when a list reader reuses checked membership',
  refusesRemovalAfterPermission, serviceTimeoutMs);

/** Exercise a review while the assistant is still using a tool. */
async function readsApprovalsDuringToolProgress(type: string)
{
  const context = await fixture();
  const originalRead = context.options.store.readStream.bind(context.options.store);
  let injected = false;

  /** Inject the tool event immediately after reading membership. */
  async function* appendAfterMemberRead(...args: Parameters<typeof originalRead>)
  {
    yield* originalRead(...args);
    if (args[0] !== aliceMembership || injected)
      return;
    injected = true;
    const data: Record<string, string> = { conversationId: 'tool-chat',
      turnId: 'tool-chat-turn', callId: 'call_1', serverId: 'fixture', toolName: 'write' };
    if (type === nativeConsentRefused) {
      delete data['callId'];
      delete data['toolName'];
      data['nativeRequestId'] = '17';
      data['serverName'] = 'oc_0123456789';
      data['reason'] = unsupportedConsent;
    }
    if (type === nativeRequestRefused) {
      delete data['callId'];
      delete data['toolName'];
      delete data['serverId'];
      data['nativeRequestId'] = '19';
      data['requestKind'] = shellRequest;
      data['outcome'] = declinedRequest;
    }
    if (type === toolCallFinished)
      data['status'] = WorkStatus.Completed;
    await context.append('conversation-tool-chat', type, data, false);
  }
  try {
    await context.agentSession('tool-chat');
    context.options.store.readStream = appendAfterMemberRead;
    const request = { url: '/api/conversations/tool-chat/approvals', headers: context.headers() };
    const response = await context.app.inject(request);
    assert.equal(injected, true);
    assert.equal(response.statusCode, 200, response.body);
    const jsonCheck = expect(reviews.parse(response.json()));
    jsonCheck.toMatchObject({ cards: [] });
  } finally {
    context.options.store.readStream = originalRead;
    await context.close();
  }
}
it.each([toolCallStarted, toolCallFinished, nativeConsentRefused,
  nativeRequestRefused])(
  'keeps approval reads available when %s arrives during the access check',
  readsApprovalsDuringToolProgress, serviceTimeoutMs);

it('HTTP: agent session history read survives the assistant starting a turn',
  historyDuringTurnStart, serviceTimeoutMs);

/** Keep a pending history response available while an assistant starts a turn. */
async function historyDuringTurnStart()
{
  const context = await fixture();
  try {
    await context.agentSession('agent');
    const pause = pauseFirstHistoryRead(context);
    const reading = context.app.inject({ url: '/api/conversations/agent/messages',
      headers: context.headers() });
    await pause.reached;
    await context.append(agentConversation, SharedEvent.TurnStarted, {
      conversationId: 'agent', turnId: 'agent-turn', assistantId: 'assistant',
    }, false);
    pause.release();
    const response = await reading;
    assert.equal(response.statusCode, 200);
  } finally {
    await context.close();
  }
}

it('WS: a slow content read stays open while the assistant completes a turn',
  socketDuringTurnCompletion, serviceTimeoutMs);

/** Check that completion of a turn does not disconnect a reader. */
async function socketDuringTurnCompletion()
{
  const context = await fixture();
  const { frames: received, receive } = socketInbox(chatMessageSchema);
  let socket: WebSocket | undefined;
  let wss: ReturnType<typeof attachWebSocketServer> | undefined;
  try {
    await context.agentSession('agent');
    await context.append(agentConversation, SharedEvent.TurnStarted, {
      conversationId: 'agent', turnId: 'agent-turn', assistantId: 'assistant',
    }, false);
    await context.runner.run(conversations);
    const address = await context.app.listen({ host: '127.0.0.1', port: 0 });
    wss = attachWebSocketServer(context.app.server, context.app.log, context.config,
      { feed: context.feed, binding: context.options.binding, chat: context.options });
    const pause = pauseFirstHistoryRead(context);
    socket = new WebSocket(`${address.replace('http:', 'ws:')}/ws`, { headers: context.headers() });
    socket.on('message', receive);
    await once(socket, 'open');
    socket.send(JSON.stringify({ type: SessionFrame.Subscribe, topic: conversationTopic,
      conversationId: 'agent', since: 0 }));
    await pause.reached;
    await context.append(agentConversation, SharedEvent.TurnCompleted, {
      conversationId: 'agent', turnId: 'agent-turn',
    }, false);
    await delay(2100);
    pause.release();

    /** Wait until the server confirms or refuses the subscription. */
    function settled()
    {
      return received.some(isReadyOrRefused);
    }
    await until(settled);
    assert.equal(received.some(isRefused), false);
    assert.equal(received.some(isReady), true);
    assert.equal(socket.readyState, WebSocket.OPEN);
  } finally {
    socket?.terminate();
    if (wss) {

      /** Wait for the test listener to stop accepting clients. */
      function closeServer(resolve: () => void)
      {
        wss!.close(resolve);
      }
      await new Promise<void>(closeServer);
    }
    await context.close();
  }
}

it('keeps history, list and socket fast on a session with 1,502 events',
  longAgentSession, 600_000);

/** Measure initial reads, subscription and sending with a long saved history. */
async function longAgentSession()
{
  const context = await fixture();
  const { frames: received, receive } = socketInbox(chatMessageSchema);
  let socket: WebSocket | undefined;
  let wss: ReturnType<typeof attachWebSocketServer> | undefined;
  try {
    await completeChatWelcome(context.nats.store, context.runner);
    await context.agentSession('long');
    const count = 1500;
    const previousHead = await context.nats.store.head();
    const encrypted = ({ utterance: 'delta' });
    for (let index = 0; index < count; index++) {
      const event = envelope('test', 'conversation-long', SharedEvent.MessageDelta, {
        conversationId: 'long', turnId: 'long-turn', messageId: 'reply',
          contentType: MessageField.Text, ...encrypted,
      });
      await context.nats.connection.request(wireSubject(event.subject), JSON.stringify(event));
    }
    assert.equal(await context.nats.store.head(), previousHead + count);
    await context.runner.run(conversations);
    let started = performance.now();
    const read = await context.app.inject({ url: '/api/conversations/long/messages',
      headers: context.headers() });
    const readMs = performance.now() - started;
    started = performance.now();
    const list = await context.app.inject({ url: '/api/conversations', headers: context.headers() });
    const listMs = performance.now() - started;
    assert.equal(read.statusCode, 200, 'Long-session history');
    assert.equal(list.statusCode, 200, 'Long-session list');
    assert.ok(readMs < 1500);
    assert.ok(listMs < 1500);
    const address = await context.app.listen({ host: '127.0.0.1', port: 0 });
    const realtime = { feed: context.feed, binding: context.options.binding, chat: context.options };
    wss = attachWebSocketServer(context.app.server, context.app.log, context.config, realtime);
    const connectionOptions = { headers: context.headers() };
    socket = new WebSocket(`${address.replace('http:', 'ws:')}/ws`, connectionOptions);
    socket.on('message', receive);
    await once(socket, 'open');
    const subscription = {
      type: SessionFrame.Subscribe, topic: conversationTopic, conversationId: 'long', since: 0,
    };
    started = performance.now();
    socket.send(JSON.stringify(subscription));

    /** Identify when Server has caught up with the requested history. */
    function ready()
    {
      return received.some(isReady);
    }
    await until(ready);
    const socketMs = performance.now() - started;
    assert.ok(socketMs < 1500);
    await delay(350);
    assert.equal(socket.readyState, WebSocket.OPEN);
    assert.equal(received.some(isRefused), false);
    socket.terminate();
    const sendRequest = {
      method: HttpMethod.Write, url: '/api/conversations/long/messages',
      headers: context.headers(), payload: { id: 'long-send', text: 'Next question' },
    };
    const sent = await context.app.inject(sendRequest);
    assert.equal(sent.statusCode, 200, 'Long-session send');
    const retried = await context.app.inject(sendRequest);
    assert.equal(retried.statusCode, 200, 'Long-session retry');
    assert.equal(retried.body, sent.body);
    await context.runner.run(conversations);
    const status = await context.app.inject({
      url: '/api/conversations/long/changes/long-send', headers: context.headers(),
    });
    assert.equal(status.statusCode, 200, 'Long-session status');
    const jsonCheck = expect(chatChangeSchema.parse(status.json()));
    jsonCheck.toMatchObject({ status: WorkStatus.Appended, commandId: 'long-send' });
    console.log(`1,502 events: history ${readMs.toFixed(0)} ms; list ${listMs.toFixed(0)} ms; ` +
      `socket ready ${socketMs.toFixed(0)} ms`);
  } finally {
    socket?.terminate();
    if (wss) {

      /** Wait for the test listener to stop accepting clients. */
      function closeServer(resolve: () => void)
      {
        wss!.close(resolve);
      }
      await new Promise<void>(closeServer);
    }
    await context.close();
  }
}

const unchangedAccessEvents = [
  { subject: agentConversation, type: SharedEvent.TurnCompleted,
    data: { conversationId: 'agent', turnId: 'agent-turn' } },
  { subject: agentConversation, type: SharedEvent.TurnFailed,
    data: { conversationId: 'agent', turnId: 'agent-turn', reason: Reply.Unavailable } },
  { subject: 'participation-agent', type: ChatEvent.Closed,
    data: { conversationId: 'agent', closedBy: ActorId.Alice } },
  { subject: agentConversation, type: fileUploaded, data: {
    conversationId: 'agent', fileId: 'file', uploadedBy: ActorId.Alice, name: 'notes.txt',
    size: 5, sha256: 'a'.repeat(64), mime: 'text/plain', objectKey: 'test/agent/file',
  } },
  { subject: agentConversation, type: fileDelivered, data: {
    conversationId: 'agent', fileId: 'file', computerId: 'computer', sha256: 'a'.repeat(64),
  } },
  { subject: aliceMembership, type: SharedEvent.MemberInvited, data: {
    memberId: ActorId.Alice, invitationId: 'next', email: 'alice@example.test',
    role: AccessRole.Member, invitedBy: ActorId.Owner,
  } },
  { subject: 'ownership-test', type: ownershipSeeded, data: { ownerIds: [ActorId.Alice] } },
];

type AccessEvent = { subject: string; type: string; data: EventPayload };
it.each(unchangedAccessEvents)('keeps HTTP reads authorised during $type', readDuringActivity,
  serviceTimeoutMs);

/** Return the saved conversation after unrelated work changes the event log. */
async function readDuringActivity(event: AccessEvent)
{
  const context = await fixture();
  let pause: ReturnType<typeof pauseFirstHistoryRead> | undefined;
  try {
    await context.agentSession('agent');
    pause = pauseFirstHistoryRead(context);
    const request = { url: '/api/conversations/agent/messages', headers: context.headers() };
    const reading = context.app.inject(request);
    await pause.reached;
    await context.append(event.subject, event.type, event.data, false);
    pause.release();
    assert.equal((await reading).statusCode, 200);
  } finally {
    pause?.release();
    await context.close();
  }
}

const changedAccessEvents = [
  { subject: 'participation-agent', type: ChatEvent.ParticipantAdded,
    data: { conversationId: 'agent', participantId: ActorId.Bob, addedBy: ActorId.Alice } },
  { subject: 'participation-agent', type: ChatEvent.ParticipantRemoved,
    data: { conversationId: 'agent', participantId: ActorId.Alice, removedBy: ActorId.Bob } },
  { subject: aliceMembership, type: memberRemoved,
    data: { memberId: ActorId.Alice, removedBy: ActorId.Bob } },
  { subject: aliceMembership, type: SharedEvent.MemberRoleChanged,
    data: { memberId: ActorId.Alice, previousRole: AccessRole.Member, newRole: AccessRole.Admin,
      changedBy: ActorId.Bob } },
];
it.each(changedAccessEvents)('checks current history access after $type was recorded',
  readDuringAccessChange, serviceTimeoutMs);

/** Check access again if a permission changes before the reply. */
async function readDuringAccessChange(event: AccessEvent)
{
  const context = await fixture();
  let pause: ReturnType<typeof pauseFirstHistoryRead> | undefined;
  try {
    await context.agentSession('agent');
    pause = pauseFirstHistoryRead(context);
    const request = { url: '/api/conversations/agent/messages', headers: context.headers() };
    const reading = context.app.inject(request);
    await pause.reached;
    await context.append(event.subject, event.type, event.data, false);
    pause.release();
    const response = await reading;
    const removed = event.type.endsWith('.removed');
    assert.equal(response.statusCode, removed ? 403 : 200);
    const seenText = response.body.includes('Hello');
    assert.equal(seenText, !removed);
  } finally {
    pause?.release();
    await context.close();
  }
}

/** Reject someone outside the chat before reading its history. */
async function deniedMemberSkipsHistoryLoad()
{
  const context = await fixture();
  try {
    await context.agentSession('agent');
    const history = vi.spyOn(context.nats.store, 'readStream');

    /** Separate loading messages from checking a member’s access. */
    function isConversationRead(call: typeof history.mock.calls[number])
    {
      return call[0] === agentConversation;
    }
    const response = await context.app.inject({
      url: '/api/conversations/agent/messages', headers: context.headers('stranger'),
    });
    assert.equal(response.statusCode, 403);
    const conversationReads = history.mock.calls.filter(isConversationRead);
    assert.equal(conversationReads.length, 0);
    history.mockRestore();
  } finally {
    await context.close();
  }
}

it('refuses a non-member before loading conversation history',
  deniedMemberSkipsHistoryLoad, serviceTimeoutMs);

it('returns history when its content read takes more than two seconds', slowHistoryRead, serviceTimeoutMs);

/** Allow reading content to take longer than a quick access check. */
async function slowHistoryRead()
{
  const context = await fixture();
  let pause: ReturnType<typeof pauseFirstHistoryRead> | undefined;
  try {
    await context.agentSession('agent');
    pause = pauseFirstHistoryRead(context);
    const request = { url: '/api/conversations/agent/messages', headers: context.headers() };
    const reading = context.app.inject(request);
    await pause.reached;
    await delay(2100);
    pause.release();
    const response = await reading;
    assert.equal(response.statusCode, 200);
    const bodyCheck = expect(response.body);
    bodyCheck.toContain('Hello');
  } finally {
    pause?.release();
    await context.close();
  }
}

it('reports a committed send when its history reads together exceed ten seconds',
  sendWithSlowHistory, serviceTimeoutMs);

/** Confirm the committed message even when repeated history reads take time. */
async function sendWithSlowHistory()
{
  const context = await fixture();
  try {
    await completeChatWelcome(context.nats.store, context.runner);
    await context.agentSession('agent');
    const originalRead = context.options.store.readStream.bind(context.options.store);

    /** Delay access to message content without changing what was saved. */
    async function* slowMessages(subject: string, fromSequence?: number, deadline?: number)
    {
      for await (const row of originalRead(subject, fromSequence, deadline)) {
        yield row;
        // Access stops at creation. Only command history reads need this delayed continuation.
        if (subject === agentConversation && row.event.type === SharedEvent.ConversationCreated) {
          await delay(5500);
        }
      }
    }
    context.options.store.readStream = slowMessages;
    const request = {
      method: HttpMethod.Write, url: '/api/conversations/agent/messages', headers: context.headers(),
      payload: { id: 'slow-history-send', text: 'Still has its own budget' },
    };
    const response = await context.app.inject(request);
    assert.equal(response.statusCode, 200);
    const retried = await context.app.inject(request);
    assert.equal(retried.statusCode, 200);
    assert.equal(retried.body, response.body);
  } finally {
    await context.close();
  }
}

it('keeps chat readable while an ownership appointment is waiting for its IAM receipt',
  readDuringPendingOwnership, serviceTimeoutMs);

/** Keep chat readable while the owner’s permission receipt is pending. */
async function readDuringPendingOwnership()
{
  const context = await fixture();
  try {
    await context.agentSession('agent');
    await context.append(bobMembership, SharedEvent.MemberRoleChanged, {
      memberId: ActorId.Bob, previousRole: AccessRole.Member, newRole: ActorId.Owner,
        changedBy: ActorId.Owner,
    });
    await context.append('ownership-test', ownershipSeeded, { ownerIds: [ActorId.Bob] });
    await context.append('ownership-test', 'ownership.transferred', {
      memberId: ActorId.Alice, transferredBy: ActorId.Bob,
    }, false);
    const request = { url: '/api/conversations/agent/messages', headers: context.headers() };
    const response = await context.app.inject(request);
    assert.equal(response.statusCode, 200);
  } finally {
    await context.close();
  }
}

/** Check that a native refusal does not break HTTP or live history. */
async function projectedNativeRefusal(replay: boolean)
{
  const context = await fixture();
  let client: Awaited<ReturnType<typeof openChatSocket>> | undefined;
  try {
    await context.agentSession('native-audit');
    const refusal = await context.append('conversation-native-audit', nativeRequestRefused, {
      conversationId: 'native-audit', turnId: SessionFrame.Turn, nativeRequestId: '19',
      requestKind: shellRequest, outcome: declinedRequest,
    }, false);
    await context.runner.run(conversations);
    if (replay)
      await context.runner.rebuild(conversations);
    const response = await context.app.inject({
      url: '/api/conversations/native-audit/messages', headers: context.headers(),
    });
    assert.equal(response.statusCode, 200, response.body);
    const bodyCheck = expect(response.body);
    bodyCheck.toContain('Hello');
    const bodyCheckAgain = expect(response.body);
    bodyCheckAgain.not.toContain(refusal.id);
    assert.equal(response.body.includes('native_request_refused'), false);
    client = await openChatSocket(context, 'native-audit');
    const frames = JSON.stringify(client.received);
    const framesCheck = expect(frames);
    framesCheck.toContain('Hello');
    const framesCheckAgain = expect(frames);
    framesCheckAgain.not.toContain(refusal.id);
    assert.equal(frames.includes('native_request_refused'), false);
    assert.equal(client.socket.readyState, WebSocket.OPEN);
  } finally {
    await client?.close();
    await context.close();
  }
}
it.each([false, true])('loads HTTP and socket messages after a projected native refusal (replay=%s)',
  projectedNativeRefusal, serviceTimeoutMs);
