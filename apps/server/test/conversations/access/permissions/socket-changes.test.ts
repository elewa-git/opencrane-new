/** @file Observe when a WebSocket must close and when idle sessions can avoid reading history. */

import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
import { once } from 'node:events';
import { WebSocket } from 'ws';
import { expect, it } from 'vitest';

import { until } from '@opencrane/authz/testing';
import { conversations } from '@opencrane/projections/conversations';
import { chatMessageSchema, chatFeedSchema } from '@opencrane/protocol-chat-feed';

import { attachWebSocketServer } from '../../../../src/realtime/websocket.ts';
import { reviewedRemoval } from '../../../support/people/reviewed-removal.ts';
import { socketInbox } from '../../../support/sockets/socket-inbox.ts';
import { socketClose } from '../../../support/sockets/socket-close.ts';
import {
  ActorId, AccessRole, AssistantKind, SessionFrame, SessionContext, SharedEvent,
  MessageField,
} from '../../examples.ts';
import {
  conversationTopic, memberRemoved, serviceTimeoutMs, removalWindowMs,
} from '../../direct/examples.ts';
import { ChatEvent, ChatAccess, StartWire } from '../../children/wire-examples.ts';
import {
  aliceMembership, afterRecovery, agentConversation,
} from '../../../support/conversations/access/examples.ts';
import { fixture } from '../../../support/conversations/access/installation.ts';
import {
  openChatSocket, openTeamAssistantChat, countStoreReads, pauseFirstHistoryRead, isReady,
  isRefused, hasRecoveredMessage,
} from '../../../support/conversations/access/socket.ts';

it('refuses participant changes on a direct chat', directChatRejectsParticipants, serviceTimeoutMs);

/** Confirm that a two-person chat cannot accept another participant. */
async function directChatRejectsParticipants()
{
  const context = await fixture();
  try {

    await context.append('conversation-direct', SharedEvent.ConversationCreated, {
      conversationId: StartWire.Direct, createdBy: ActorId.Alice, mode: StartWire.Direct,
      participantIds: [ActorId.Alice, ActorId.Bob],
    });
    await context.runner.run(conversations);
    await context.append('conversation-direct', ChatEvent.ParticipantRemoved, {
      conversationId: StartWire.Direct, participantId: ActorId.Alice, removedBy: ActorId.Bob,
    }, false);
    const projectionResult = expect(context.runner.run(conversations));
    await projectionResult.rejects.toThrow(
      'Direct conversation is immutable');
  } finally {
    await context.close();
  }
}

it('does not read conversation streams while a direct chat socket is idle',
  idleDirectChatSocket, serviceTimeoutMs);

it('keeps dispatcher maintenance out of direct and group chats',
  humanChatDispatcherReadiness, serviceTimeoutMs);

/** Check that conversations between people do not depend on assistant dispatch. */
async function humanChatDispatcherReadiness()
{
  for (const mode of [StartWire.Direct, ChatAccess.Group] as const) {
    const context = await fixture();
    let client: Awaited<ReturnType<typeof openChatSocket>> | undefined;
    try {
      const conversationId = `human-${mode}`;
      context.options.dispatcherReady = function unavailableDispatcher()
      {
        return Promise.resolve(false);
      };

      await context.append(`conversation-${conversationId}`, SharedEvent.ConversationCreated, {
        conversationId, createdBy: ActorId.Alice, mode, participantIds: [ActorId.Alice, ActorId.Bob],
      });
      await context.runner.run(conversations);
      const request = {
        url: `/api/conversations/${conversationId}/messages`, headers: context.headers(),
      };
      const response = await context.app.inject(request);
      assert.equal(response.statusCode, 200);
      assert.equal(chatFeedSchema.parse(response.json()).dispatcherReady, true);
      client = await openChatSocket(context, conversationId);

      /** Recognise the first frame that confirms the subscription. */
      function isReady(message: ReturnType<typeof chatMessageSchema.parse>)
      {
        return message.type === SessionFrame.Ready;
      }
      assert.equal(client.received.find(isReady)?.dispatcherReady, true);
    } finally {
      await client?.close();
      await context.close();
    }
  }
}

/** Check how often an idle socket reads a two-person conversation. */
async function idleDirectChatSocket()
{
  const context = await fixture(true);
  let client: Awaited<ReturnType<typeof openChatSocket>> | undefined;
  try {

    await context.append('conversation-direct-idle', SharedEvent.ConversationCreated, {
      conversationId: 'direct-idle', createdBy: ActorId.Alice, mode: StartWire.Direct,
      participantIds: [ActorId.Alice, ActorId.Bob],
    });
    await context.runner.run(conversations);
    client = await openChatSocket(context, 'direct-idle');
    const storeReads = countStoreReads(context);
    await delay(removalWindowMs);
    assert.equal(client.socket.readyState, WebSocket.OPEN);
    assert.equal(storeReads.readStream, 0);
    assert.ok(storeReads.head <= 50);
  } finally {
    await client?.close();
    await context.close();
  }
}

it('keeps a team chat idle without OpenFGA calls and closes it when team access is removed',
  teamSocketAccessChanges, serviceTimeoutMs);

it('reconnects when OpenFGA does not apply a later team chat change',
  teamSocketReconnectsForUnappliedChange, serviceTimeoutMs);

/** Keep a team session from waiting indefinitely for OpenFGA to catch up. */
async function teamSocketReconnectsForUnappliedChange()
{
  const context = await fixture(true);
  let client: Awaited<ReturnType<typeof openChatSocket>> | undefined;
  try {
    await context.append('team-sales', 'team.created', {
      teamId: 'sales', name: 'Sales', createdBy: ActorId.Alice,
    });
    await context.append('team-sales', 'team.member_added', {
      teamId: 'sales', memberId: ActorId.Alice, addedBy: ActorId.Alice,
    });
    await context.append('assistant-shared', SharedEvent.AssistantCreated, {
      assistantId: 'shared', kind: AssistantKind.Team, ownerId: 'sales', payingGroupId: 'sales',
    });

    await context.append('conversation-team-chat-timeout', SharedEvent.ConversationCreated, {
      conversationId: 'team-chat-timeout', createdBy: ActorId.Alice, mode: SessionContext.Agent,
      assistantId: 'shared', payingGroupId: 'sales',
    });
    await context.runner.run(conversations);
    client = await openChatSocket(context, 'team-chat-timeout');

    await context.append(aliceMembership, SharedEvent.MemberRoleChanged, {
      memberId: ActorId.Alice, previousRole: AccessRole.Member, newRole: AccessRole.Admin,
        changedBy: ActorId.Bob,
    }, false);

    const closed = socketClose(client.socket);
    const waiting = delay(6500);
    const timeout = waiting.then(expireUnappliedChange);
    const closure = await Promise.race([closed, timeout]);
    assert.equal(closure[0], 1013);
  } finally {
    await client?.close();
    await context.close();
  }
}

/** Fail if Server does not request a reconnect in time. */
function expireUnappliedChange(): never
{
  throw new Error('Socket did not reconnect after OpenFGA left a change unapplied');
}

it('closes for silo removal while a role change is still being applied',
  closesForMemberRemovalDuringApply, serviceTimeoutMs);

/** Require the socket to close when the member loses organisation access. */
async function closesForMemberRemovalDuringApply()
{
  const context = await fixture(true);
  let client: Awaited<ReturnType<typeof openChatSocket>> | undefined;
  try {
    client = await openTeamAssistantChat(context, 'member-remove-during-apply');
    await context.append(aliceMembership, SharedEvent.MemberRoleChanged, {
      memberId: ActorId.Alice, previousRole: AccessRole.Member, newRole: AccessRole.Admin,
        changedBy: ActorId.Bob,
    }, false);
    const closed = socketClose(client.socket);
    const started = performance.now();
    await context.append(aliceMembership, memberRemoved, {
      memberId: ActorId.Alice, removedBy: ActorId.Bob,
    }, false);
    const waiting = delay(removalWindowMs);
    const timeout = waiting.then(expireRemovalCheck);
    const closure = await Promise.race([closed, timeout]);
    assert.ok(performance.now() - started < removalWindowMs);
    assert.equal(closure[0], 1008);
  } finally {
    await client?.close();
    await context.close();
  }
}

it('closes for team removal while a role change is still being applied',
  closesForTeamRemovalDuringApply, serviceTimeoutMs);

/** Require the socket to close when a pending change removes team access. */
async function closesForTeamRemovalDuringApply()
{
  const context = await fixture(true);
  let client: Awaited<ReturnType<typeof openChatSocket>> | undefined;
  try {
    client = await openTeamAssistantChat(context, 'team-remove-during-apply');
    await context.append(aliceMembership, SharedEvent.MemberRoleChanged, {
      memberId: ActorId.Alice, previousRole: AccessRole.Member, newRole: AccessRole.Admin,
        changedBy: ActorId.Bob,
    }, false);
    const closed = socketClose(client.socket);
    const started = performance.now();
    await context.append('team-sales', 'team.member_removed', {
      teamId: 'sales', memberId: ActorId.Alice, removedBy: ActorId.Bob,
    }, false);
    const waiting = delay(removalWindowMs);
    const timeout = waiting.then(expireRemovalCheck);
    const closure = await Promise.race([closed, timeout]);
    assert.ok(performance.now() - started < removalWindowMs);
    assert.equal(closure[0], 1008);
  } finally {
    await client?.close();
    await context.close();
  }
}

/** Separate an unrelated change from loss of permission to read the team chat. */
async function teamSocketAccessChanges()
{
  const context = await fixture(true);
  let client: Awaited<ReturnType<typeof openChatSocket>> | undefined;
  try {
    await context.append('team-sales', 'team.created', {
      teamId: 'sales', name: 'Sales', createdBy: ActorId.Alice,
    });
    await context.append('team-sales', 'team.member_added', {
      teamId: 'sales', memberId: ActorId.Alice, addedBy: ActorId.Alice,
    });
    await context.append('assistant-shared', SharedEvent.AssistantCreated, {
      assistantId: 'shared', kind: AssistantKind.Team, ownerId: 'sales', payingGroupId: 'sales',
    });

    await context.append('conversation-team-chat', SharedEvent.ConversationCreated, {
      conversationId: 'team-chat', createdBy: ActorId.Alice, mode: SessionContext.Agent,
      assistantId: 'shared', payingGroupId: 'sales',
    });
    await context.runner.run(conversations);
    client = await openChatSocket(context, 'team-chat');
    const initialChecks = context.fgaProxy!.checkCount();
    const storeReads = countStoreReads(context);
    await delay(removalWindowMs);
    assert.equal(client.socket.readyState, WebSocket.OPEN);
    assert.equal(context.fgaProxy!.checkCount(), initialChecks);
    assert.equal(storeReads.readStream, 0);
    assert.ok(storeReads.head <= 70);
    const roleChange = await context.append(aliceMembership, SharedEvent.MemberRoleChanged, {
      memberId: ActorId.Alice, previousRole: AccessRole.Member, newRole: AccessRole.Admin,
        changedBy: ActorId.Bob,
    }, false);
    await delay(300);
    assert.equal(client.socket.readyState, WebSocket.OPEN);
    await context.auth.handler.handle(roleChange, context.db);
    const encrypted = ({ utterance: afterRecovery });
    await context.append('conversation-team-chat', SharedEvent.MessagePosted, {
      conversationId: 'team-chat', authorId: ActorId.Alice, authorKind: MessageField.Human,
      contentType: MessageField.Text, ...encrypted,
    }, false);
    await context.runner.run(conversations);

    /** Wait for delivery to resume after the permission receipt arrives. */
    function deliveredAfterApply()
    {
      return client!.received.some(hasRecoveredMessage);
    }
    await until(deliveredAfterApply);
    const checksAfterDelivery = context.fgaProxy!.checkCount();
    await delay(500);
    assert.equal(client.socket.readyState, WebSocket.OPEN);
    assert.equal(context.fgaProxy!.checkCount(), checksAfterDelivery);
    const closed = socketClose(client.socket);
    const started = performance.now();
    await context.append('team-sales', 'team.member_removed', {
      teamId: 'sales', memberId: ActorId.Alice, removedBy: ActorId.Bob,
    }, false);

    /** Fail if a revoked reader still has an open socket after the deadline. */
    function expired(): never
    {
      throw new Error('Team removal did not close the socket within two seconds');
    }
    const waiting = delay(removalWindowMs);
    const timeout = waiting.then(expired);
    const closure = await Promise.race([closed, timeout]);
    assert.ok(performance.now() - started < removalWindowMs);
    assert.equal(closure[0], 1008);
    assert.equal(client.received.some(isRefused), true);
  } finally {
    await client?.close();
    await context.close();
  }
}

it('keeps an idle chat socket cheap and rechecks access when membership changes',
  idleSocketChecks, serviceTimeoutMs);

/** Count idle access checks and force a new one by removing a member. */
async function idleSocketChecks()
{
  const context = await fixture(true);
  const { frames: received, receive } = socketInbox(chatMessageSchema);
  let socket: WebSocket | undefined;
  let wss: ReturnType<typeof attachWebSocketServer> | undefined;
  try {
    await context.agentSession('agent');
    const address = await context.app.listen({ host: '127.0.0.1', port: 0 });
    const realtime = { feed: context.feed, binding: context.options.binding,
      chat: context.options };
    wss = attachWebSocketServer(context.app.server, context.app.log, context.config, realtime);
    const connectionOptions = { headers: context.headers() };
    socket = new WebSocket(`${address.replace('http:', 'ws:')}/ws`, connectionOptions);
    socket.on('message', receive);
    await once(socket, 'open');
    const subscription = { type: SessionFrame.Subscribe, topic: conversationTopic,
      conversationId: 'agent', since: 0 };
    const checksBeforeSubscription = context.fgaProxy!.checkCount();
    socket.send(JSON.stringify(subscription));

    /** Identify when Server has caught up with the requested history. */
    function ready()
    {
      return received.some(isReady);
    }
    await until(ready);
    const initialChecks = context.fgaProxy!.checkCount();
    assert.equal(initialChecks - checksBeforeSubscription, 3);
    const storeReads = countStoreReads(context);
    await delay(removalWindowMs);
    assert.equal(socket.readyState, WebSocket.OPEN);
    assert.equal(context.fgaProxy!.checkCount() - initialChecks, 0);
    assert.equal(storeReads.readStream, 0);
    assert.ok(storeReads.head <= 50);

    await context.append(agentConversation, SharedEvent.TurnStarted, {
      conversationId: 'agent', turnId: 'agent-turn', assistantId: 'assistant',
    }, false);
    await context.runner.run(conversations);
    await delay(300);
    assert.equal(socket.readyState, WebSocket.OPEN);
    assert.equal(context.fgaProxy!.checkCount(), initialChecks);

    await context.append(aliceMembership, SharedEvent.MemberRoleChanged, {
      memberId: ActorId.Alice, previousRole: AccessRole.Member, newRole: AccessRole.Admin,
        changedBy: ActorId.Bob,
    }, false);

    /** Detect a permission check after the membership change. */
    function accessRechecked()
    {
      return context.fgaProxy!.checkCount() >= initialChecks + 3;
    }
    await until(accessRechecked);
    await delay(300);
    assert.equal(socket.readyState, WebSocket.OPEN);
    assert.equal(context.fgaProxy!.checkCount(), initialChecks + 3);

    const closed = socketClose(socket);
    const started = performance.now();
    await context.append(aliceMembership, memberRemoved, {
      memberId: ActorId.Alice, removedBy: ActorId.Bob,
    }, false);

    /** Fail if a revoked reader still has an open socket after the deadline. */
    function expired(): never
    {
      throw new Error('Socket removal took more than two seconds');
    }
    const waiting = delay(removalWindowMs);
    const timeout = waiting.then(expired);
    const closure = await Promise.race([closed, timeout]);
    assert.ok(performance.now() - started < removalWindowMs);
    assert.equal(closure[0], 1008);
    assert.equal(received.some(isRefused), true);
    assert.equal(context.fgaProxy!.checkCount(), initialChecks + 3);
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

it('catches a member removal written after the access positions were read',
  removalDuringAccessCheck, serviceTimeoutMs);

/** Revoke a member after the first access check but before Server can return history. */
async function removalDuringAccessCheck()
{
  const context = await fixture();
  let client: Awaited<ReturnType<typeof openChatSocket>> | undefined;
  try {
    await context.agentSession('injected-removal');
    client = await openChatSocket(context, 'injected-removal');
    const realHead = context.options.store.head.bind(context.options.store);
    let armed = true;
    const injected = Promise.withResolvers<void>();

    /** Check each request for a position against the real event store. */
    async function head(subject?: string, deadline?: number)
    {
      const position = await realHead(subject, deadline);
      if (armed && subject === aliceMembership) {
        armed = false;
        await context.append(aliceMembership, memberRemoved, {
          memberId: ActorId.Alice, removedBy: ActorId.Bob,
        }, false);
        injected.resolve();
      }
      return position;
    }
    context.options.store.head = head;
    const closed = socketClose(client.socket);
    const started = performance.now();
    await injected.promise;
    const waiting = delay(removalWindowMs);
    const timeout = waiting.then(expireRemovalCheck);
    const closure = await Promise.race([closed, timeout]);
    assert.ok(performance.now() - started < removalWindowMs);
    assert.equal(closure[0], 1008);
  } finally {
    await client?.close();
    await context.close();
  }
}

/** Fail if a removal leaves the viewer connected beyond the deadline. */
function expireRemovalCheck(): never
{
  throw new Error('Member removal during the access check did not close the socket');
}

it('revokes a socket within two seconds while its content read is waiting',
  removalDuringSlowSocketRead, serviceTimeoutMs);

/** Register the observer before sending a subscription that can reply immediately. */
async function waitForMessage(socket: WebSocket): Promise<void>
{
  await once(socket, 'message');
}

/** Require prompt revocation even while the database is holding a reply. */
async function removalDuringSlowSocketRead()
{
  const context = await fixture();
  const { frames: received, receive } = socketInbox(chatMessageSchema);
  let socket: WebSocket | undefined;
  const otherSockets: WebSocket[] = [];
  let wss: ReturnType<typeof attachWebSocketServer> | undefined;
  let pause: ReturnType<typeof pauseFirstHistoryRead> | undefined;
  try {
    await context.agentSession('agent');
    await context.append(aliceMembership, SharedEvent.MemberRoleChanged, {
      memberId: ActorId.Alice, previousRole: AccessRole.Member, newRole: AccessRole.Admin,
        changedBy: ActorId.Bob,
    });
    await context.append('conversation-direct-removal', SharedEvent.ConversationCreated, {
      conversationId: 'direct-removal', createdBy: ActorId.Alice, mode: StartWire.Direct,
      participantIds: [ActorId.Alice, ActorId.Bob],
    });
    const remove = await reviewedRemoval(context.app, context.config, context.options,
      context.runner);
    const address = await context.app.listen({ host: '127.0.0.1', port: 0 });
    const realtime = { feed: context.feed, binding: context.options.binding,
      chat: context.options };
    wss = attachWebSocketServer(context.app.server, context.app.log, context.config, realtime);
    const subscriptions = [{ type: SessionFrame.Subscribe, topic: 'members', since: 0 },
      { type: SessionFrame.Subscribe, topic: conversationTopic, conversationId: 'direct-removal',
        since: 0 }];
    for (const subscription of subscriptions) {
      const connection = { headers: context.headers() };
      const other = new WebSocket(`${address.replace('http:', 'ws:')}/ws`, connection);
      otherSockets.push(other);
      await once(other, 'open');
      const firstMessage = waitForMessage(other);
      other.send(JSON.stringify(subscription));
      await firstMessage;
    }
    pause = pauseFirstHistoryRead(context);
    const connectionOptions = { headers: context.headers() };
    socket = new WebSocket(`${address.replace('http:', 'ws:')}/ws`, connectionOptions);
    socket.on('message', receive);
    await once(socket, 'open');
    const subscription = { type: SessionFrame.Subscribe, topic: conversationTopic,
      conversationId: 'agent', since: 0 };
    socket.send(JSON.stringify(subscription));
    await pause.reached;
    const closed = socketClose(socket);
    const started = performance.now();
    await remove();

    /** Fail if a revoked reader still has an open socket after the deadline. */
    function expired(): never
    {
      throw new Error('Socket removal took more than two seconds');
    }
    const waiting = delay(removalWindowMs);
    const timeout = waiting.then(expired);
    const closure = await Promise.race([closed, timeout]);
    assert.ok(performance.now() - started < removalWindowMs);

    /** Wait for all subscriptions opened by the removed member to end. */
    function allClosed()
    {
      return otherSockets.every(isClosed);
    }

    /** Check whether the client has observed the end of the connection. */
    function isClosed(connection: WebSocket)
    {
      return connection.readyState === WebSocket.CLOSED;
    }
    await until(allClosed, 1900);
    assert.ok(performance.now() - started < removalWindowMs);
    assert.equal(closure[0], 1008);
    assert.equal(socket.readyState, WebSocket.CLOSED);
    assert.equal(received.some(isRefused), true);
    assert.equal(received.some(isReady), false);
    const read = await fetch(`${address}/api/conversations/agent/messages`,
      { headers: context.headers() });
    assert.equal(read.status, 403);
  } finally {
    pause?.release();
    socket?.terminate();
    for (const other of otherSockets) other.terminate();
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
