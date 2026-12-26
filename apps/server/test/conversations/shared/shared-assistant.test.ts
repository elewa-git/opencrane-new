/** @file Check who can start work on a shared assistant and which group pays. */
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { generateKeyPairSync } from 'node:crypto';
import { writeFile } from 'node:fs/promises';
import { once } from 'node:events';
import { setTimeout as delay } from 'node:timers/promises';

import { Pool } from 'pg';
import { WebSocket, WebSocketServer, type RawData } from 'ws';
import { z } from 'zod';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';

import { conversationUtteranceSchema } from '@opencrane/events-conversations-prose';
import { tokenIssuer } from '@opencrane/auth/tokens';
import * as modelAuthority from '@opencrane/authz/checks/authority';
import { chatCommand, chatHistory } from '@opencrane/conversations/commands';
import { SandboxClient } from '../../../src/computers/sandbox.ts';
import { computerFrameSchema } from '@opencrane/conversations-frames';
import { sessionCookie } from '@opencrane/auth/testing/fixtures';
import { rebuildMembers } from '@opencrane/authz/rebuild';
import { until } from '@opencrane/authz/testing';
import { modelGrantHandler } from '@opencrane/models/model-grants';
import { envelope } from '@opencrane/event-store/model-event';
import { history } from '@opencrane/event-store/event-history';
import { computers } from '@opencrane/projections/computers';
import { conversations } from '@opencrane/projections/conversations';
import { groups, readGroups } from '@opencrane/projections/groups';
import { connectMemberFeed, pgDb } from '@opencrane/projections/postgres';
import { ProjectionRunner, readEvents } from '@opencrane/projections/runner';
import { createLogger } from '@opencrane/observability';
import { lifecycleHandlers } from '@opencrane/computers-lifecycle';
import * as privateHistory from '@opencrane/conversations-context/private';
import { turnMessage } from '@opencrane/conversations/bridge-input';
import type { AgentSession } from '@opencrane/conversations/bridge-input/types';
import { turnCommand } from '@opencrane/computers-lifecycle/turns';

import { connectBridge, watchBridges } from '../../../src/chat/bridge.ts';
import { recordReport } from '../../../src/chat/reports/reports.ts';
import {
  assistantReply, conversationList, isTurnAppend, turnStarted,
} from '../../support/shared-assistant-messages.ts';
import { socketInbox } from '../../support/sockets/socket-inbox.ts';
import { socketClose } from '../../support/sockets/socket-close.ts';
import { attachWebSocketServer } from '../../../src/realtime/websocket.ts';
import { buildServer } from '../../../src/server.ts';
import { assistantSnapshot } from '../../../src/chat/turns/bridge-conversation.ts';
import { cleanClosedConversation } from '../../../src/chat/commands/close-cleanup.ts';
import {
  config, nats, fga, dbs, app, auth, runner, directory, chat, grants, creation, append, request,
  initialise, close, keepsOneRequestDeadline,
} from './assistant/setup.ts';
import {
  refusesSharedChildWithoutDisconnecting, refusesUnpaidTurn, refusesClosedPrivateTurn,
} from './assistant/bridge.ts';
import {
  AccessCase, AccessRole, ActorId, AssistantKind, ContextStream, Execution, GrantResource,
  HttpMethod, MessageField, SessionContext, SessionFrame, SharedEvent, SigningFormat, WorkStatus,
} from '../examples.ts';

beforeAll(initialise, 120_000);
afterAll(close);

async function createsSharedAssistantOnce()
{
  const response = await request(HttpMethod.Write, '/api/assistants', creation);
  assert.equal(response.statusCode, 200);
  const responseJsonCheck = expect(response.json());
  responseJsonCheck.toMatchObject({ status: WorkStatus.Appended, assistantId: 'team-shared' });
  const retry = await request(HttpMethod.Write, '/api/assistants', creation);
  const creationReplyCheck = expect(retry.json());
  creationReplyCheck.toEqual(response.json());
  const rows = await history(nats.store, 'assistant-team-shared', 'test');
  const rowsCheck = expect(rows);
  rowsCheck.toHaveLength(1);
  const firstPayloadCheck = expect(rows[0]?.event.data);
  firstPayloadCheck.toEqual({ assistantId: 'team-shared', ownerId: AccessCase.Sales,
    kind: AssistantKind.Team, payingGroupId: AccessCase.Sales, name: 'Sales assistant', grants });
}
it('an admin creates a group assistant once with explicit grants', createsSharedAssistantOnce);

async function admitsBootstrappedOwner()
{
  const input = { ...creation, assistantId: 'team-first-owner-shared', commandId: 'first-owner-create' };
  assert.equal((await request(HttpMethod.Write, '/api/assistants', input, 'bootstrap-owner')).statusCode, 200);
  await append('team-sales', 'team.member_added', {
    teamId: AccessCase.Sales, memberId: 'bootstrap-owner', addedBy: ActorId.Owner,
  });
  const rows = await history(nats.store, 'assistant-team-first-owner-shared', 'test');
  await auth.handler.handle(rows[0]!.event, pgDb(dbs.queue));
  const session = { id: 'first-owner-session', conversationId: 'first-owner-session',
    assistantId: 'team-first-owner-shared', payingGroupId: AccessCase.Sales };
  assert.equal((await request(HttpMethod.Write, '/api/conversations', session, 'bootstrap-owner'))
    .statusCode, 200);
}
it('the installed first owner can create a group assistant and bind shared work',
  admitsBootstrappedOwner);

async function provisionsExplicitGrantsAndOneComputer()
{
  const rows = await history(nats.store, 'assistant-team-shared', 'test');
  const created = rows[0]!.event;
  const db = pgDb(dbs.queue);
  await auth.handler.handle(created, db);
  const claim = lifecycleHandlers(nats.store)[1];
  await claim.handle(created, db);
  await claim.handle(created, db);
  const lifecycle = await history(nats.store, 'computer-team-shared', 'test');
  const lifecycleCheck = expect(lifecycle);
  lifecycleCheck.toHaveLength(1);
  const seed = modelGrantHandler(nats.store);
  await seed.handle(created, db);
  await seed.handle(created, db);
  for await (const row of readEvents(nats.store, 1, await nats.store.head())) {
    if (row.event.type === SharedEvent.GrantGiven)
      await auth.handler.handle(row.event, db);
  }
  assert.equal((await auth.actsFor(ActorId.Alice, 'team-shared')).allowed, true);
  assert.equal((await auth.actsFor(ActorId.Bob, 'team-shared')).allowed, true);
  assert.equal((await auth.use('person', ActorId.Bob, GrantResource.Model, 'gpt-6.1-sol')).allowed, true);
  assert.equal((await auth.use('assistant', 'team-shared', GrantResource.Model, 'gpt-6-luna')).allowed, false);
  const rebuilt = await rebuildMembers(fga.apiUrl, 'test', nats.reader);
  assert.equal((await rebuilt.actsFor(ActorId.Bob, 'team-shared')).allowed, true);
  assert.equal((await rebuilt.use('assistant', 'team-shared', GrantResource.Model, 'gpt-6.1-sol')).allowed, true);
  await runner.run(computers);
  const detail = await request(HttpMethod.Read, '/api/assistants/team-shared', undefined, ActorId.Bob);
  assert.equal(detail.statusCode, 200);
  const detailJsonCheck = expect(detail.json());
  detailJsonCheck.toMatchObject({ rows: [{ ownerId: AccessCase.Sales, kind: AssistantKind.Team,
    name: 'Sales assistant', status: WorkStatus.Claiming, generation: 1 }] });
  assert.equal((await auth.use('person', ActorId.Bob, 'shared_desktop', 'team-shared')).allowed, false);
}
it('replays group rights and selected grants and repeated reactions claim one computer',
  provisionsExplicitGrantsAndOneComputer);

async function keepsGrantKindsDistinct()
{
  const input = { ...creation, assistantId: 'team-sales', commandId: 'sales-assistant' };
  assert.equal((await request(HttpMethod.Write, '/api/assistants', input)).statusCode, 200);
  const rows = await history(nats.store, 'assistant-team-sales', 'test');
  const db = pgDb(dbs.queue);
  await auth.handler.handle(rows[0]!.event, db);
  const handler = modelGrantHandler(nats.store);
  await handler.handle(rows[0]!.event, db);
  for await (const row of readEvents(nats.store, 1, await nats.store.head())) {
    if (row.event.type === SharedEvent.GrantGiven)
      await auth.handler.handle(row.event, db);
  }
  assert.equal((await auth.use('assistant', 'team-sales', GrantResource.Model, 'gpt-6.1-sol')).allowed, true);
  assert.equal((await auth.use('person', ActorId.Bob, GrantResource.Model, 'gpt-6.1-sol')).allowed, true);
  const rebuilt = await rebuildMembers(fga.apiUrl, 'test', nats.reader);
  assert.equal((await rebuilt.use('assistant', 'team-sales', GrantResource.Model, 'gpt-6.1-sol')).allowed, true);
  assert.equal((await rebuilt.use('person', ActorId.Bob, GrantResource.Model, 'gpt-6.1-sol')).allowed, true);
  const expectedGrant = { resourceType: GrantResource.Model, resourceId: 'gpt-6.1-sol', relation: 'use' };
  await runner.run(groups);
  const currentGroups = await readGroups(db, 'test', AccessCase.Sales);
  const currentGrantsCheck = expect(currentGroups[0]?.access.grants);
  currentGrantsCheck.toContainEqual(expectedGrant);
  await runner.rebuild(groups);
  const replayedGroups = await readGroups(db, 'test', AccessCase.Sales);
  const replayedGrantsCheck = expect(replayedGroups[0]?.access.grants);
  replayedGrantsCheck.toContainEqual(expectedGrant);
}
it('assistant and owning group keep distinct resource grants after replay',
  keepsGrantKindsDistinct);

async function refusesAnotherMembersPrivateSession()
{
  for (const id of [ActorId.Alice, ActorId.Bob]) {
    const input = { id: `create-${id}`, conversationId: id,
      assistantId: 'team-shared', payingGroupId: AccessCase.Sales };
    assert.equal((await request(HttpMethod.Write, '/api/conversations', input, id)).statusCode, 200);
    const rows = await history(nats.store, `conversation-${id}`, 'test');
    await auth.handler.handle(rows[0]!.event, pgDb(dbs.queue));
    const message = { id: `message-${id}`, text: `Private request from ${id}` };
    assert.equal((await request(HttpMethod.Write, `/api/conversations/${id}/messages`, message, id))
      .statusCode, 200);
  }
  // Even a mistaken participant grant cannot disclose a private execution session.
  await append('conversation-alice', 'participant.added', {
    conversationId: ActorId.Alice, participantId: ActorId.Bob, addedBy: ActorId.Owner,
  });
  await runner.run(conversations);
  assert.equal((await request(HttpMethod.Read, '/api/conversations/alice/messages', undefined, ActorId.Bob))
    .statusCode, 403);
  assert.equal((await request(HttpMethod.Write, '/api/conversations/alice/messages', {
    id: 'bob-resume', text: 'Resume Alice context',
  }, ActorId.Bob)).statusCode, 403);
  const list = await request(HttpMethod.Read, '/api/conversations', undefined, ActorId.Bob);
  const listBodyCheck = expect(list.body);
  listBodyCheck.not.toContain('Private request from alice');
  const listJsonCheck = expect(list.json());
  listJsonCheck.toMatchObject({ rows: [{ conversationId: ActorId.Bob }] });
  const retry = { id: 'create-alice', conversationId: ActorId.Alice, assistantId: 'team-shared',
    payingGroupId: AccessCase.Sales };
  assert.equal((await request(HttpMethod.Write, '/api/conversations', retry, ActorId.Alice)).statusCode, 200);
  assert.equal((await request(HttpMethod.Write, '/api/conversations', { ...retry, payingGroupId: 'other' },
    ActorId.Alice)).statusCode, 403);
}
it('refuses cross-member reads and resumption even with a conversation participant grant',
  refusesAnotherMembersPrivateSession);

async function listsSharedAssistantKindWithoutConfiguration()
{
  const response = await request(HttpMethod.Read, '/api/conversations', undefined, ActorId.Bob);
  assert.equal(response.statusCode, 200);
  const listResponse = conversationList.parse(response.json());
  const row = listResponse.rows[0];
  const rowCheck = expect(row);
  rowCheck.toMatchObject({ conversationId: ActorId.Bob, assistantKind: AssistantKind.Team });
  rowCheck.not.toHaveProperty('sessionConfiguration');
}
it('lists the shared assistant kind without a session configuration',
  listsSharedAssistantKindWithoutConfiguration);

async function refusesPrivateWebSocketRead()
{
  if (!chat)
    throw new Error('Missing chat fixture');
  const feed = await connectMemberFeed(dbs.queue.options.connectionString!);
  assert.equal(await feed.memberId('test', config.issuerUrl, ActorId.Bob), ActorId.Bob);
  const address = await app.listen({ host: '127.0.0.1', port: 0 });
  const realtimeChat = { ...chat, feed };
  const realtime = { feed, binding: auth.binding, chat: realtimeChat };
  const websocketServer = attachWebSocketServer(app.server, app.log, config, realtime);
  const session = { sub: ActorId.Bob, orgId: 'org-test', roles: [],
    authTime: 1790856000, exp: 2000000000 };
  const headers = { origin: 'https://app.example.test',
    cookie: sessionCookie(config, session).cookie };
  const socket = new WebSocket(`${address.replace('http:', 'ws:')}/ws`, { headers });
  const messages: string[] = [];
  function collect(raw: RawData)
  {
    const bytes = z.instanceof(Buffer);
    const message = bytes.parse(raw);
    messages.push(message.toString());
  }
  function closed(resolve: () => void)
  {
    websocketServer.close(resolve);
  }
  socket.on('message', collect);
  try {
    await once(socket, 'open');
    const closure = socketClose(socket);
    const subscription = { type: SessionFrame.Subscribe, topic: 'conversation',
      conversationId: ActorId.Alice, since: 0 };
    socket.send(JSON.stringify(subscription));
    const [code] = await closure;
    assert.equal(code, 1008);
    const messagesCheck = expect(messages);
    messagesCheck.toHaveLength(1);
    const receivedFrameCheck = expect(computerFrameSchema.parse(JSON.parse(messages[0]!)));
    receivedFrameCheck.toMatchObject({ type: SessionFrame.Refused });
    const messageTextCheck = expect(messages.join(' '));
    messageTextCheck.not.toContain('Private request from alice');
  } finally {
    socket.terminate();
    await new Promise<void>(closed);
    await feed.close();
  }
}
it('refuses another member at the authenticated WebSocket transcript route',
  refusesPrivateWebSocketRead);

async function refusesSwappedThreadAtAdmission()
{
  const lifecycle = await history(nats.store, 'computer-team-shared', 'test');
  const computer = z.object({ computerId: z.string() });
  const data = computer.parse(lifecycle[0]!.event.data);
  const computerId = data.computerId;
  await append('computer-team-shared', 'computer.ready', {
    assistantId: 'team-shared', computerId, generation: 1, podUid: 'pod',
  });
  const context = { silo: 'test', computerId, assistantId: 'team-shared' };
  const alice = { conversationId: ActorId.Alice, turnId: 'message-alice',
    threadId: 'alice-thread', status: WorkStatus.Started, executionMode: Execution.Restricted };
  const turnCheck = expect(turnCommand(nats.store, context, alice));
  await turnCheck.rejects.toThrow('binding');
  const authorisedContext = { ...context, binding: auth.binding };
  const first = await turnCommand(nats.store, authorisedContext, alice);
  const firstCheck = expect(first);
  firstCheck.toMatchObject({ requesterId: ActorId.Alice, payingGroupId: AccessCase.Sales });
  const swappedThreadCheck = expect(turnCommand(nats.store, authorisedContext, { ...alice, conversationId: ActorId.Bob,
    turnId: 'message-bob' }));
  await swappedThreadCheck.rejects.toThrow('Thread');
  const bob = await turnCommand(nats.store, authorisedContext, { ...alice, conversationId: ActorId.Bob,
    turnId: 'message-bob', threadId: 'bob-thread' });
  const bobCheck = expect(bob);
  bobCheck.toMatchObject({ requesterId: ActorId.Bob, payingGroupId: AccessCase.Sales });
  const firstTurnCheck = expect(await turnCommand(nats.store, authorisedContext, alice));
  firstTurnCheck.toEqual(first);
  const busy = await request(HttpMethod.Read, '/api/assistants/team-shared', undefined, ActorId.Alice);
  const busyJsonCheck = expect(busy.json());
  busyJsonCheck.toMatchObject({ rows: [{ busy: true }] });
  await turnCommand(nats.store, authorisedContext, { ...alice, status: WorkStatus.Completed });
  await turnCommand(nats.store, authorisedContext, { ...alice, conversationId: ActorId.Bob,
    turnId: 'message-bob', threadId: 'bob-thread', status: WorkStatus.Completed });
  const idle = await request(HttpMethod.Read, '/api/assistants/team-shared', undefined, ActorId.Alice);
  const idleJsonCheck = expect(idle.json());
  idleJsonCheck.toMatchObject({ rows: [{ busy: false }] });
}
it('admits concurrent requester threads and refuses a thread previously bound to another member',
  refusesSwappedThreadAtAdmission);

async function keepsAuthorisedPayerImmutable()
{
  await append('team-support', 'team.created', {
    teamId: 'support', name: 'Support', createdBy: ActorId.Owner,
  });
  await append('team-support', 'team.member_added', {
    teamId: 'support', memberId: ActorId.Alice, addedBy: ActorId.Owner,
  });
  const wrongPayer = { id: 'unrelated-payer', conversationId: 'unrelated-payer',
    assistantId: 'team-shared', payingGroupId: 'support' };
  assert.equal((await request(HttpMethod.Write, '/api/conversations', wrongPayer, ActorId.Alice)).statusCode, 403);
  const changed = { id: 'create-alice', conversationId: ActorId.Alice, assistantId: 'team-shared',
    payingGroupId: 'support' };
  assert.equal((await request(HttpMethod.Write, '/api/conversations', changed, ActorId.Alice)).statusCode, 403);
  const original = await history(nats.store, 'conversation-alice', 'test');
  const originalPayloadCheck = expect(original[0]?.event.data);
  originalPayloadCheck.toMatchObject({ payingGroupId: AccessCase.Sales });
}
it('refuses switching to another authorised payer on a retry', keepsAuthorisedPayerImmutable);

async function ignoresOtherMembersPendingChanges()
{
  await append('team-sales', 'team.member_added', {
    teamId: AccessCase.Sales, memberId: 'carol', addedBy: ActorId.Owner,
  }, false);
  const transcript = await request(HttpMethod.Read, '/api/conversations/alice/messages', undefined, ActorId.Alice);
  const transcriptStatusCodeCheck = expect(transcript.statusCode, transcript.body);
  transcriptStatusCodeCheck.toBe(200);
  const list = await request(HttpMethod.Read, '/api/conversations', undefined, ActorId.Alice);
  const listStatusCodeCheck = expect(list.statusCode, list.body);
  listStatusCodeCheck.toBe(200);
  const listJsonCheck = expect(list.json());
  listJsonCheck.toMatchObject({ rows: [{ conversationId: ActorId.Alice }] });
  const assistants = await request(HttpMethod.Read, '/api/assistants', undefined, ActorId.Alice);
  const assistantsStatusCodeCheck = expect(assistants.statusCode, assistants.body);
  assistantsStatusCodeCheck.toBe(200);
  const receipt = await request(HttpMethod.Read, '/api/assistants/team-shared/changes/create-shared',
    undefined, ActorId.Bob);
  assert.equal(receipt.statusCode, 403);
}
it('keeps own sessions and assistant selection available during another member IAM delay',
  ignoresOtherMembersPendingChanges);

async function retriesOwnPendingMembership()
{
  if (!chat)
    throw new Error('Missing chat fixture');
  await append('team-sales', 'team.member_removed', {
    teamId: AccessCase.Sales, memberId: ActorId.Alice, removedBy: ActorId.Owner,
  });
  const pending = await append('team-sales', 'team.member_added', {
    teamId: AccessCase.Sales, memberId: ActorId.Alice, addedBy: ActorId.Owner,
  }, false);
  const feed = await connectMemberFeed(dbs.queue.options.connectionString!);
  const realtime = { feed, binding: auth.binding, chat: { ...chat, feed } };
  const socketApp = buildServer(config, { chat });
  const address = await socketApp.listen({ host: '127.0.0.1', port: 0 });
  const websocketServer = attachWebSocketServer(socketApp.server, socketApp.log, config, realtime);
  const session = { sub: ActorId.Alice, orgId: 'org-test', roles: [],
    authTime: 1790856000, exp: 2000000000 };
  const headers = { origin: 'https://app.example.test',
    cookie: sessionCookie(config, session).cookie };
  const socket = new WebSocket(`${address.replace('http:', 'ws:')}/ws`, { headers });
  const messages: string[] = [];
  function collect(raw: Buffer)
  {
    messages.push(raw.toString());
  }
  function closeServer(resolve: () => void)
  {
    websocketServer.close(resolve);
  }
  socket.on('message', collect);
  try {
    await once(socket, 'open');
    const transcript = await request(HttpMethod.Read, '/api/conversations/alice/messages', undefined, ActorId.Alice);
    assert.equal(transcript.statusCode, 503);
    const list = await request(HttpMethod.Read, '/api/conversations', undefined, ActorId.Alice);
    const listStatusCodeCheck = expect(list.statusCode, list.body);
    listStatusCodeCheck.toBe(503);
    const selection = await request(HttpMethod.Read, '/api/assistants', undefined, ActorId.Alice);
    assert.equal(selection.statusCode, 503);
    const closed = socketClose(socket);
    const subscription = { type: SessionFrame.Subscribe, topic: 'conversation',
      conversationId: ActorId.Alice, since: 0 };
    socket.send(JSON.stringify(subscription));
    assert.equal((await closed)[0], 1013);
    const messageTextCheck = expect(messages.join(' '));
    messageTextCheck.not.toContain(SessionFrame.Refused);
  } finally {
    socket.terminate();
    await new Promise<void>(closeServer);
    await socketApp.close();
    await feed.close();
    await auth.handler.handle(pending, pgDb(dbs.queue));
  }
  const applied = await request(HttpMethod.Read, '/api/conversations/alice/messages', undefined, ActorId.Alice);
  assert.equal(applied.statusCode, 200);
}
it('returns retryable HTTP and socket errors for own membership still being applied',
  retriesOwnPendingMembership);

async function readsAfterPayerRemoval()
{
  const input = { ...creation, commandId: AccessCase.BillingAssistant, assistantId: AccessCase.BillingAssistant,
    payingGroupId: 'support' };
  const created = await request(HttpMethod.Write, '/api/assistants', input);
  assert.equal(created.statusCode, 200);
  const rows = await history(nats.store, 'assistant-team-billing-assistant', 'test');
  await auth.handler.handle(rows[0]!.event, pgDb(dbs.queue));
  const claim = lifecycleHandlers(nats.store)[1];
  await claim.handle(rows[0]!.event, pgDb(dbs.queue));
  await runner.run(computers);
  const session = { id: 'billing-session', conversationId: 'billing-session',
    assistantId: AccessCase.BillingAssistant, payingGroupId: 'support' };
  assert.equal((await request(HttpMethod.Write, '/api/conversations', session, ActorId.Alice)).statusCode, 200);
  const sessions = await history(nats.store, 'conversation-billing-session', 'test');
  await auth.handler.handle(sessions[0]!.event, pgDb(dbs.queue));
  await runner.run(conversations);
  await append('team-support', 'team.member_removed', {
    teamId: 'support', memberId: ActorId.Alice, removedBy: ActorId.Owner,
  });
  const transcript = await request(HttpMethod.Read, '/api/conversations/billing-session/messages',
    undefined, ActorId.Alice);
  const transcriptStatusCodeCheck = expect(transcript.statusCode, transcript.body);
  transcriptStatusCodeCheck.toBe(200);
  const list = await request(HttpMethod.Read, '/api/conversations', undefined, ActorId.Alice);
  assert.equal(list.statusCode, 200);
  const listBodyCheck = expect(list.body);
  listBodyCheck.toContain('billing-session');
  const assistants = await request(HttpMethod.Read, '/api/assistants', undefined, ActorId.Alice);
  const assistantsStatusCodeCheck = expect(assistants.statusCode, assistants.body);
  assistantsStatusCodeCheck.toBe(200);
  const selection = assistants.json<{
    rows: { assistantId: string; canStartSession: boolean }[];
  }>();
  function isBillingAssistant(row: typeof selection.rows[number])
  {
    return row.assistantId === AccessCase.BillingAssistant;
  }
  assert.equal(selection.rows.find(isBillingAssistant)?.canStartSession, false);
  const post = { id: 'payer-removed-message', text: 'Cannot charge support' };
  assert.equal((await request(HttpMethod.Write, '/api/conversations/billing-session/messages', post,
    ActorId.Alice)).statusCode, 403);
}
it('reads own history after payer removal while refusing new spending', readsAfterPayerRemoval);
it('refuses an unpaid turn, accepts Stop and admits another member on the same bridge',
  refusesUnpaidTurn);

// Reuse the list probe to bound the work for many sessions on one assistant.
async function listsSixtyTeamSessions()
{
  if (!chat)
    throw new Error('Missing chat fixture');
  for (let index = 0; index < 60; index++) {
    const conversationId = `team-list-${index}`;
    const input = { id: `create-${conversationId}`, conversationId,
      assistantId: 'team-shared', payingGroupId: AccessCase.Sales };
    const response = await request(HttpMethod.Write, '/api/conversations', input, ActorId.Alice);
    const responseStatusCodeCheck = expect(response.statusCode, response.body);
    responseStatusCodeCheck.toBe(200);
    const rows = await history(nats.store, `conversation-${conversationId}`, 'test');
    await auth.handler.handle(rows[0]!.event, pgDb(dbs.queue));
  }
  await runner.run(conversations);
  const reads = vi.spyOn(nats.store, 'readStream');
  try {
    const rows: { conversationId: string }[] = [];
    let nextCursor: string | null = null;
    do {
      reads.mockClear();
      const started = performance.now();
      let url = '/api/conversations';
      if (nextCursor)
        url += `?cursor=${encodeURIComponent(nextCursor)}`;
      const response = await request(HttpMethod.Read, url, undefined, ActorId.Alice);
      const elapsed = performance.now() - started;
      const responseStatusCodeCheck = expect(response.statusCode, response.body);
      responseStatusCodeCheck.toBe(200);
      const result = response.json<{ rows: { conversationId: string }[];
        nextCursor: string | null }>();
      const resultRowsLengthCheck = expect(result.rows.length);
      resultRowsLengthCheck.toBeLessThanOrEqual(20);
      rows.push(...result.rows);
      nextCursor = result.nextCursor;
      const elapsedCheck = expect(elapsed);
      elapsedCheck.toBeLessThan(3000);
      const readCountCheck = expect(reads.mock.calls.length);
      readCountCheck.toBeLessThan(140);
    } while (nextCursor);
    function isTeamList(row: typeof rows[number])
    {
      return row.conversationId.startsWith('team-list-');
    }
    const teamRows = rows.filter(isTeamList);
    const teamRowsCheck = expect(teamRows);
    teamRowsCheck.toHaveLength(60);
    function conversationId(row: typeof rows[number])
    {
      return row.conversationId;
    }
    const conversationIds = teamRows.map(conversationId);
    assert.equal(new Set(conversationIds).size, 60);
  } finally {
    reads.mockRestore();
  }
}
it('lists 60 private team sessions without repeating each assistant access check',
  listsSixtyTeamSessions, 120_000);
const closedPrivateTurns = it.each(['conversation', 'participation']);
closedPrivateTurns(
  'refuses one member after %s changes and admits another on the same bridge',
  refusesClosedPrivateTurn);

async function refusesRevokedOwnerGroupBeforeIamCatchesUp()
{
  await append('team-support', 'team.member_added', {
    teamId: 'support', memberId: ActorId.Bob, addedBy: ActorId.Owner,
  });
  const record = envelope('test', 'team-sales', 'team.member_removed', {
    teamId: AccessCase.Sales, memberId: ActorId.Bob, removedBy: ActorId.Owner,
  });
  assert.equal((await nats.store.append({ event: record,
    expectedSequence: await nats.store.head('team-sales') })).status, WorkStatus.Appended);
  const input = { id: 'removed-member', conversationId: 'removed-member', assistantId: 'team-shared',
    payingGroupId: 'support' };
  assert.equal((await request(HttpMethod.Write, '/api/conversations', input, ActorId.Bob)).statusCode, 403);
  assert.equal((await request(HttpMethod.Read, '/api/conversations/bob/messages', undefined, ActorId.Bob))
    .statusCode, 403);
  const list = await request(HttpMethod.Read, '/api/conversations', undefined, ActorId.Bob);
  assert.equal(list.statusCode, 200);
  const listJsonCheck = expect(list.json());
  listJsonCheck.toEqual({ rows: [], nextCursor: null });
}
it('refuses a revoked assistant audience even with a different authorised payer and stale IAM',
  refusesRevokedOwnerGroupBeforeIamCatchesUp);

async function serialisesRepeatedCreation()
{
  const first = { ...creation, assistantId: 'team-race', commandId: 'create-race' };
  const second = { ...first, commandId: 'create-race-again' };
  const firstRequest = request(HttpMethod.Write, '/api/assistants', first);
  const secondRequest = request(HttpMethod.Write, '/api/assistants', second);
  const results = await Promise.all([firstRequest, secondRequest]);
  function status(response: typeof results[number])
  {
    return response.statusCode;
  }
  const statuses = results.map(status);
  statuses.sort();
  const statusesCheck = expect(statuses);
  statusesCheck.toEqual([200, 409]);
  const rows = await history(nats.store, 'assistant-team-race', 'test');
  const rowsCheck = expect(rows);
  rowsCheck.toHaveLength(1);
  const claim = lifecycleHandlers(nats.store)[1];
  await claim.handle(rows[0]!.event, pgDb(dbs.queue));
  await claim.handle(rows[0]!.event, pgDb(dbs.queue));
  const claimedComputersCheck = expect(await history(nats.store, 'computer-team-race', 'test'));
  claimedComputersCheck.toHaveLength(1);
  assert.equal((await request(HttpMethod.Write, '/api/assistants', {
    ...first, grants: [{ resourceType: GrantResource.Model, resourceId: 'gpt-6-luna' }],
  })).statusCode, 409);
  assert.equal((await request(HttpMethod.Write, '/api/assistants', {
    ...creation, assistantId: 'team-forbidden', commandId: 'member-create',
  }, ActorId.Alice)).statusCode, 403);
}
it('racing creation commands cannot claim extra computers and altered retries refuse',
  serialisesRepeatedCreation);

async function validatesCreationInput()
{
  for (const changes of [
    { assistantId: 'personal-future-member' },
    { name: 'Sales\0assistant' },
    { payingGroupId: 'missing-group' },
    { grants: [{ resourceType: GrantResource.ToolServer, resourceId: 'invalid.server' }] },
  ]) {
    const input = { ...creation, ...changes, commandId: 'invalid-input' };
    const response = await request(HttpMethod.Write, '/api/assistants', input);
    assert.equal(response.statusCode, changes.payingGroupId ? 403 : 400);
  }
}
it('refuses personal ids, NUL names, missing payers and invalid MCP ids', validatesCreationInput);
it('late identity resolution cannot restart the assistant creation deadline', keepsOneRequestDeadline);

async function privateServerFixture(name: string, personal = false)
{
  if (!chat)
    throw new Error('Missing chat fixture');
  const assistantId = `team-private-${name}`;
  const computerId = `private-${name}`;
  const group = `private-${name}`;
  await append(`team-${group}`, 'team.created', { teamId: group, name: group, createdBy: ActorId.Owner });
  for (const member of [ActorId.Alice, ActorId.Bob]) {
    await append(`team-${group}`, 'team.member_added', { teamId: group, memberId: member, addedBy: ActorId.Owner });
  }
  await append(`assistant-${assistantId}`, 'assistant.created', { assistantId,
    ownerId: personal ? ActorId.Alice : group,
    kind: personal ? AssistantKind.Personal : AssistantKind.Team, payingGroupId: group });
  await append(`computer-${assistantId}`, 'computer.claimed', {
    assistantId, computerId, generation: 1, tokenId: 'token:test' });
  await append(`computer-${assistantId}`, 'computer.ready', {
    assistantId, computerId, generation: 1, podUid: 'pod' });
  for (const member of [ActorId.Alice, ActorId.Bob]) {
    const conversationId = `${name}-${member}`;

    await append(`conversation-${conversationId}`, 'conversation.created', {
      conversationId, assistantId, createdBy: member, mode: SessionContext.Agent, payingGroupId: group });
  }
  const key = generateKeyPairSync('ec', { namedCurve: 'P-256',
    privateKeyEncoding: { type: SigningFormat.Private, format: 'pem' },
    publicKeyEncoding: { type: SigningFormat.Public, format: 'pem' } });
  const keyPath = `${directory}/${name}-key.pem`;
  await writeFile(keyPath, key.privateKey, { mode: 0o600 });
  const tokens = await tokenIssuer({ privateKeyPath: keyPath, issuer: 'https://bridge.test/' });
  const context = { silo: 'test', assistantId, computerId, binding: auth.binding };
  async function post(member: string, id: string, text = id, memoryFree = false)
  {
    const result = await chatCommand(nats.store, { silo: 'test', memberId: member },
      { id, text, conversationId: `${name}-${member}`,
        ...(memoryFree ? { executionMode: Execution.MemoryFree } : {}) });
    assert.equal(result.status, WorkStatus.Appended);
  }
  const server = createServer();
  const websocketServer = new WebSocketServer({ server });
  let computerSocket!: WebSocket;
  const { frames, receive } = socketInbox(assistantReply);
  function connected(socket: WebSocket)
  {
    computerSocket = socket;
    socket.on('message', receive);
  }
  websocketServer.on('connection', connected);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  if (!address || typeof address === 'string')
    throw new Error('No port');
  const link = await connectBridge(chat, { ...context, bearer: 'test',
    url: `ws://127.0.0.1:${address.port}/bridge` }, tokens);
  let sequence = 0;
  const previous = new Map<string, number>();
  async function report(member: string, turnId: string, type: string,
    extra: Record<string, z.core.util.JSONType> = {})
  {
    const identifier = z.string();
    const conversationId = identifier.parse(extra['conversationId'] ?? `${name}-${member}`);
    const value = { sequence: ++sequence, previousSequence: previous.get(conversationId) ?? 0,
      conversationId, turnId, assistantId, requesterId: member, type, ...extra };
    previous.set(conversationId, sequence);
    computerSocket.send(JSON.stringify(value));
    await until(function acknowledged()
    {
      return frames.some(function matches(frame)
      {
        return frame['sequence'] === sequence;
      })
        || link.socket.readyState !== WebSocket.OPEN;
    }, 65_000);
    return frames.find(function matches(frame)
    {
      return frame['sequence'] === sequence;
    });
  }
  async function closeFixture()
  {
    computerSocket.terminate();
    link.socket.terminate();
    await link.settled();
    websocketServer.close();
    server.close();
  }
  return { context, post, report, frames, link, close: closeFixture, tokens, server, computerSocket };
}

const refusesMismatchedTeamModeBeforeAccessCheck = async (mode: string | undefined) =>
{
  const test = await privateServerFixture(`mode-${String(mode)}`);
  const fence = vi.spyOn(modelAuthority, 'authorityFence');
  try {
    await test.post(ActorId.Alice, `wrong-mode-${mode}`);
    await test.post(ActorId.Bob, `right-mode-${mode}`);
    fence.mockClear();
    const extra = { threadId: 'wrong-mode-thread', ...(mode ? { executionMode: mode } : {}) };
    const refused = await test.report(ActorId.Alice, `wrong-mode-${mode}`, SharedEvent.TurnStarted, extra);
    const refusedCheck = expect(refused);
    refusedCheck.toMatchObject({ refused: 'Execution mode mismatch' });
    refusedCheck.not.toHaveProperty('token');
    refusedCheck.not.toHaveProperty('context');
    const fenceCheck = expect(fence);
    fenceCheck.not.toHaveBeenCalled();
    const rows = await history(nats.store, `computer-${test.context.assistantId}`, 'test');
    const lastPayloadCheck = expect(rows.at(-1)?.event.data);
    lastPayloadCheck.toMatchObject({ status: WorkStatus.Failed });
    const admitted = await test.report(ActorId.Bob, `right-mode-${mode}`, SharedEvent.TurnStarted, {
      threadId: 'right-mode-thread', executionMode: Execution.Restricted });
    const admittedCheck = expect(admitted);
    admittedCheck.toHaveProperty('token');
    await test.report(ActorId.Bob, `right-mode-${mode}`, SharedEvent.TurnCompleted);
    assert.equal(test.link.socket.readyState, WebSocket.OPEN);
  } finally {
    fence.mockRestore();
    await test.close();
  }
};
const invalidModes = it.each([Execution.MemoryFree, undefined]);
invalidModes(
  'refuses a team start reported as %s before opening access, without closing the bridge',
  refusesMismatchedTeamModeBeforeAccessCheck
);

const refusesPrivateThreadReuseByTheSameRequester = async () =>
{
  const test = await privateServerFixture('thread-reuse');
  try {
    await test.post(ActorId.Alice, 'thread-first');
    await test.post(ActorId.Alice, 'thread-second');
    await test.post(ActorId.Bob, 'thread-bob');
    await test.report(ActorId.Alice, 'thread-first', SharedEvent.TurnStarted, {
      threadId: 'reused-private', executionMode: Execution.Restricted });
    await test.report(ActorId.Alice, 'thread-first', SharedEvent.TurnCompleted);
    const refused = await test.report(ActorId.Alice, 'thread-second', SharedEvent.TurnStarted, {
      threadId: 'reused-private', executionMode: Execution.Restricted });
    const refusedCheck = expect(refused);
    refusedCheck.toMatchObject({ refused: 'Private thread reused' });
    assert.equal(test.link.socket.readyState, WebSocket.OPEN);
    const turnCheck = expect(turnCommand(nats.store, test.context, { conversationId: 'thread-reuse-bob',
      turnId: 'thread-bob', threadId: 'reused-private', status: WorkStatus.Started,
      executionMode: Execution.Restricted }));
    await turnCheck.rejects.toThrow('another requester');
    const closed = socketClose(test.link.socket);
    const reusedThread = { threadId: 'reused-private', executionMode: Execution.Restricted };
    await test.report(ActorId.Bob, 'thread-bob', SharedEvent.TurnStarted, reusedThread);
    assert.equal((await closed)[0], 1008);
  } finally {
    await test.close();
  }
};
it(
  'refuses private thread reuse by the same requester and retains the cross-requester refusal',
  refusesPrivateThreadReuseByTheSameRequester
);

const sendsOnlyAliceSCompletedExchangeAfterAdmission = async () =>
{
  const test = await privateServerFixture('context');
  try {
    await test.post(ActorId.Alice, 'context-first', 'alice-request-canary');
    await test.report(ActorId.Alice, 'context-first', SharedEvent.TurnStarted, {
      threadId: 'context-first-thread', executionMode: Execution.Restricted });
    await test.report(ActorId.Alice, 'context-first', SharedEvent.MessageDelta, { messageId: 'reply', text: 'delta-only-canary' });
    await test.report(ActorId.Alice, 'context-first', 'agent.reasoning_summarised', { text: 'reasoning-canary' });
    await test.report(ActorId.Alice, 'context-first', 'agent.command_ran', { commandDigest: 'a'.repeat(64), exitCode: 0 });
    await test.report(ActorId.Alice, 'context-first', SharedEvent.MessageCompleted, { messageId: 'reply', text: 'alice-reply-canary' });
    await test.report(ActorId.Alice, 'context-first', SharedEvent.TurnCompleted);
    await test.post(ActorId.Alice, 'context-next');
    const ack = await test.report(ActorId.Alice, 'context-next', SharedEvent.TurnStarted, {
      threadId: 'context-next-thread', executionMode: Execution.Restricted });
    const ackCheck = expect(ack);
    ackCheck.toHaveProperty('context');
    const text = JSON.stringify(ack);
    const textCheck = expect(text);
    textCheck.toContain('alice-request-canary');
    textCheck.toContain('alice-reply-canary');
    textCheck.not.toMatch(/delta-only-canary|reasoning-canary|commandDigest/u);
    await test.post(ActorId.Bob, 'context-bob');
    const bob = await test.report(ActorId.Bob, 'context-bob', SharedEvent.TurnStarted, {
      threadId: 'context-bob-thread', executionMode: Execution.Restricted });
    const bobTextCheck = expect(JSON.stringify(bob));
    bobTextCheck.not.toContain('alice-');
    await test.post(ActorId.Alice, 'context-tools', 'tools', true);
    const tools = await test.report(ActorId.Alice, 'context-tools', SharedEvent.TurnStarted, {
      threadId: 'context-tools-thread', executionMode: Execution.MemoryFree });
    const toolsCheck = expect(tools);
    toolsCheck.toHaveProperty('token');
    toolsCheck.not.toHaveProperty('context');
  } finally {
    await test.close();
  }
};
it(
  'sends only Alice’s completed exchange after admission and no private context to Bob or memory-free work',
  sendsOnlyAliceSCompletedExchangeAfterAdmission
);

const readsLongPrivateContextOnlyAfterTheTurn = async () =>
{
  const test = await privateServerFixture('long-context');
  try {
    await test.post(ActorId.Alice, 'long-first');
    const content = ({ utterance: 'delta' });
    const events: ReturnType<typeof envelope>[] = [];
    for (let index = 0; index < 400; index++) {
      const event = envelope('test', ContextStream.Long, SharedEvent.MessageDelta, {
        conversationId: 'long-context-alice', turnId: 'long-first', messageId: 'reply',
        contentType: MessageField.Text, ...content }, `long-delta-${index}`);
      events.push(event);
    }
    await nats.seed(events);
    const nextContent = ({ utterance: 'next message' });
    const nextMessage = envelope('test', ContextStream.Long, SharedEvent.MessagePosted, {
      conversationId: 'long-context-alice', authorId: ActorId.Alice, authorKind: MessageField.Human,
      contentType: MessageField.Text, ...nextContent,
    }, 'long-next');
    await nats.seed([nextMessage]);
    const reads = vi.spyOn(nats.store, 'readStream');
    const appends = vi.spyOn(nats.store, 'append');
    const fence = vi.spyOn(modelAuthority, 'authorityFence');
    try {
      const ack = await test.report(ActorId.Alice, 'long-next', SharedEvent.TurnStarted, {
        threadId: 'long-thread', executionMode: Execution.Restricted });
      assert.equal(test.link.socket.readyState, WebSocket.OPEN);
      const ackCheck = expect(ack);
      ackCheck.toHaveProperty('context');
      ackCheck.toHaveProperty('token');
      const accessDeadlineCheck = expect(fence.mock.calls[0]?.[2]);
      accessDeadlineCheck.toEqual(['member-alice', `assistant-${test.context.assistantId}`,
        'team-private-long-context', 'team-private-long-context']);
      const opened = fence.mock.invocationCallOrder[0]!;
      const turnAppendIndex = appends.mock.calls.findIndex(isTurnAppend);
      const saved = appends.mock.invocationCallOrder[turnAppendIndex]!;
      const contextReads: number[] = [];
      for (const [index, call] of reads.mock.calls.entries()) {
        if (call[0] === ContextStream.Long)
          contextReads.push(reads.mock.invocationCallOrder[index]!);
      }
      assert.equal(contextReads.some(function during(order)
      {
        return order > opened && order < saved;
      }), false);
      assert.equal(contextReads.some(function after(order)
      {
        return order > saved;
      }), true);
    } finally {
      reads.mockRestore();
      appends.mockRestore();
      fence.mockRestore();
    }
  } finally {
    await test.close();
  }
};
it(
  'reads long private context only after the turn append and keeps the four small access streams',
  readsLongPrivateContextOnlyAfterTheTurn,
  120_000
);

const storesLostOutputAcceptsReplayOverTextAnd = async () =>
{
  const test = await privateServerFixture('output-lost');
  try {
    await test.post(ActorId.Alice, 'output-turn');
    const base = { conversationId: 'output-lost-alice', turnId: 'output-turn',
      assistantId: test.context.assistantId, requesterId: ActorId.Alice };
    const output = { ...base, sequence: 1, previousSequence: 0, type: SharedEvent.MessageCompleted,
      messageId: 'reply', text: 'output-canary' };
    assert.equal(await recordReport(nats.store, test.context, output), 'recorded');
    assert.equal(await recordReport(nats.store, test.context,
      { ...base, sequence: 1, previousSequence: 0, type: SharedEvent.OutputLost }), 'duplicate');
    assert.equal(await recordReport(nats.store, test.context,
      { ...base, sequence: 2, previousSequence: 1, type: SharedEvent.OutputLost }), 'recorded');
    await recordReport(nats.store, test.context,
      { ...base, sequence: 3, previousSequence: 2, type: SharedEvent.TurnStarted, threadId: 'lost-thread' });
    const reportCheck = expect(recordReport(nats.store, test.context,
      { ...base, sequence: 3, previousSequence: 2, type: SharedEvent.OutputLost }));
    await reportCheck.rejects.toThrow('Report sequence reused');
    const rows = await history(nats.store, 'conversation-output-lost-alice', 'test');
    assert.equal(rows.at(-2)?.event.type, SharedEvent.OutputLost);
  } finally {
    await test.close();
  }
};
it(
  'stores lost output, accepts replay over text, and rejects replay over a start report',
  storesLostOutputAcceptsReplayOverTextAnd
);

const storesTheMemoryFreeRequestAndRefusesChanged = async () =>
{
  const test = await privateServerFixture('request-mode');
  try {
    const url = '/api/conversations/request-mode-alice/messages';
    const posted = await request(HttpMethod.Write, url, { id: 'requested-tools', text: 'tools',
      executionMode: Execution.MemoryFree }, ActorId.Alice);
    const postedStatusCodeCheck = expect(posted.statusCode, posted.body);
    postedStatusCodeCheck.toBe(200);
    const retry = { id: 'requested-tools', text: 'tools' };
    const changed = await request(HttpMethod.Write, url, retry, ActorId.Alice);
    assert.equal(changed.statusCode, 409);
    for (const executionMode of [Execution.Restricted, 'other']) {
      const invalid = { id: 'invalid-mode', text: 'tools', executionMode };
      const rejected = await request(HttpMethod.Write, url, invalid, ActorId.Alice);
      assert.equal(rejected.statusCode, 400);
    }
    const rows = await history(nats.store, 'conversation-request-mode-alice', 'test');
    const lastPayloadCheck = expect(rows.at(-1)?.event.data);
    lastPayloadCheck.toMatchObject({ executionMode: Execution.MemoryFree });
  } finally {
    await test.close();
  }
};
it(
  'stores the memory-free request and refuses changed retries and other modes',
  storesTheMemoryFreeRequestAndRefusesChanged
);

/** Only the upgrade path changes when the fake Computer connects to Server. */
type UpgradeRequest = { url?: string };

const dispatchesRequiredExecutionModes = async (personal: boolean) =>
{
  const test = await privateServerFixture(`dispatch-${String(personal)}`, personal);
  const stop = new AbortController();
  const watcherPool = new Pool({ connectionString: await dbs.postgres() });
  const watcherDb = pgDb(watcherPool);
  const watcherLogger = createLogger('dispatch-fixture');
  const watcherProjection = new ProjectionRunner(watcherDb, nats.store, watcherLogger);
  await watcherProjection.initialise(conversations);
  const kube = new SandboxClient('/unused-test-kubeconfig', 'test');
  const credentials = vi.spyOn(kube, 'credentials');
  credentials.mockResolvedValue(undefined);
  function rewrite(request: UpgradeRequest)
  {
    request.url = '/bridge';
  }
  test.server.on('upgrade', rewrite);
  const address = test.server.address();
  if (!address || typeof address === 'string')
    throw new Error('No port');
  let work: Promise<void> | undefined;
  try {
    await test.post(ActorId.Alice, `dispatch-first-${personal}`);
    await test.post(ActorId.Bob, `dispatch-tools-${personal}`, 'tools', true);
    for (const member of [ActorId.Alice, ActorId.Bob]) {
      const rows = await history(nats.store, `conversation-dispatch-${personal}-${member}`, 'test');
      const created = rows[0]!;
      await conversations.apply(watcherDb, created.event, created.sequence);
    }
    work = watchBridges({ ...chat!, db: watcherDb }, test.tokens, kube, `http://127.0.0.1:${address.port}`, stop.signal);
    await until(function dispatched()
    {
      return test.frames.some(function first(frame)
      {
        return frame['id'] === `dispatch-first-${personal}`;
      })
        && test.frames.some(function tools(frame)
        {
          return frame['id'] === `dispatch-tools-${personal}`;
        });
    });
    await delay(300);
    const expected = personal ? Execution.MemoryFree : Execution.Restricted;
    const testFramesCheck = expect(test.frames);
    testFramesCheck.toContainEqual(expect.objectContaining({ type: SessionFrame.Turn,
      id: `dispatch-first-${personal}`, executionMode: expected }));
    testFramesCheck.toContainEqual(expect.objectContaining({ type: SessionFrame.Turn,
      id: `dispatch-tools-${personal}`, executionMode: Execution.MemoryFree }));
  } finally {
    stop.abort();
    await work;
    credentials.mockRestore();
    await test.close();
    await conversations.drop(watcherDb);
    await watcherPool.end();
  }
};
const requestedExecutionModes = it.each([false, true]);
requestedExecutionModes(
  'dispatches required execution modes, personal=%s',
  dispatchesRequiredExecutionModes
);

async function refusesOnlyTheTurnWhenPrivateContextIsUnavailable()
{
  const test = await privateServerFixture('context-unavailable');
  await test.post(ActorId.Alice, 'context-unavailable-turn');
  await test.post(ActorId.Bob, 'context-available-turn');
  const readStream = nats.store.readStream.bind(nats.store);
  const appendEvent = nats.store.append.bind(nats.store);
  let admitted = false;
  let failureInjected = false;
  async function rememberAdmission(...args: Parameters<typeof appendEvent>)
  {
    const result = await appendEvent(...args);
    if (isTurnAppend(args))
      admitted = true;
    return result;
  }
  const appends = vi.spyOn(nats.store, 'append');
  appends.mockImplementation(rememberAdmission);
  async function* readWithContextFailure(...args: Parameters<typeof readStream>)
  {
    if (args[0] === ContextStream.Unavailable && admitted && !failureInjected) {
      failureInjected = true;
      throw new Error('Context fixture unavailable');
    }
    yield* readStream(...args);
  }
  const reads = vi.spyOn(nats.store, 'readStream');
  reads.mockImplementation(readWithContextFailure);
  try {
    const ack = await test.report(ActorId.Alice, 'context-unavailable-turn', SharedEvent.TurnStarted, {
      threadId: 'context-unavailable-thread', executionMode: Execution.Restricted });
    const ackCheck = expect(ack);
    ackCheck.toMatchObject({ refused: 'Private context unavailable' });
    ackCheck.not.toHaveProperty('token');
    ackCheck.not.toHaveProperty('context');
    assert.equal(test.link.socket.readyState, WebSocket.OPEN);
    const rows = await history(nats.store, `computer-${test.context.assistantId}`, 'test');
    const lastEventCheck = expect(rows.at(-1)?.event);
    lastEventCheck.toMatchObject({ type: SharedEvent.ComputerClosed,
      data: { turnId: 'context-unavailable-turn', status: WorkStatus.Failed } });
    const bob = await test.report(ActorId.Bob, 'context-available-turn', SharedEvent.TurnStarted, {
      threadId: 'context-available-thread', executionMode: Execution.Restricted });
    const bobCheck = expect(bob);
    bobCheck.toHaveProperty('token');
  } finally {
    reads.mockRestore();
    appends.mockRestore();
    await test.close();
  }
}
it('refuses only the private turn when context is unavailable and keeps other members connected',
  refusesOnlyTheTurnWhenPrivateContextIsUnavailable);

const removedBridgeCases = [
  { personal: true, repeat: false },
  { personal: true, repeat: true },
  { personal: false, repeat: false },
  { personal: false, repeat: true },
];

async function refusesRemovedBridgeRequester(testCase: typeof removedBridgeCases[number])
{
  const name = `removed-${testCase.personal}-${testCase.repeat}`;
  const turnId = `queued-${name}`;
  const test = await privateServerFixture(name, testCase.personal);
  try {
    await append('budget-test', 'budget.ceiling_set', {
      scope: AccessCase.Global, dailyCeilingCents: 2000, ceilingCents: 20000,
      setBy: ActorId.Owner, defaultPayingGroupId: AccessCase.Sales,
    });
    await test.post(ActorId.Alice, turnId);
    const start = { threadId: 'removed-thread',
      executionMode: testCase.personal ? Execution.MemoryFree : Execution.Restricted };
    if (testCase.repeat) {
      const first = await test.report(ActorId.Alice, turnId, SharedEvent.TurnStarted, start);
      const firstCheck = expect(first);
      firstCheck.toHaveProperty('token');
    }
    await append('member-alice', 'member.removed', {
      memberId: ActorId.Alice, removedBy: ActorId.Owner,
    }, false);
    await append('member-alice', 'member.invited', {
      memberId: ActorId.Alice, invitationId: 'later-invite', role: AccessRole.Member,
      email: 'alice@example.test', invitedBy: ActorId.Owner,
      invitedIdentity: { issuer: config.issuerUrl, sub: ActorId.Alice },
    }, false);
    const memberAccessCheck = expect(await auth.check(ActorId.Alice, AccessRole.Member));
    memberAccessCheck.toMatchObject({ allowed: true });
    const refused = await test.report(ActorId.Alice, turnId, SharedEvent.TurnStarted, start);
    assert.equal(test.link.rejection, undefined);
    assert.equal(test.link.socket.readyState, WebSocket.OPEN);
    const refusedCheck = expect(refused);
    refusedCheck.toMatchObject({ refused: 'Active silo membership required' });
    refusedCheck.not.toHaveProperty('token');
    refusedCheck.not.toHaveProperty('context');
    assert.equal(test.link.socket.readyState, WebSocket.OPEN);
  } finally {
    vi.restoreAllMocks();
    await test.close();
    await restoreAliceMembership();
  }
}
const removedBridgeRequests = it.each(removedBridgeCases);
removedBridgeRequests(
  'refuses bridge tokens after removal with old SQL and IAM, personal=$personal repeat=$repeat',
  refusesRemovedBridgeRequester);

async function refusesRemovalDuringPrivateHistory()
{
  const test = await privateServerFixture('removed-context');
  const readStream = nats.store.readStream.bind(nats.store);
  let removed = false;
  async function* removeDuringHistory(subject: string, from?: number, deadline?: number)
  {
    if (subject === ContextStream.Removed) {
      const rows = await history(nats.store, `computer-${test.context.assistantId}`, 'test');
      function isStarted(row: typeof rows[number])
      {
        return row.event.type === turnStarted;
      }
      if (!removed && rows.some(isStarted)) {
        removed = true;
        await append('member-alice', 'member.removed', {
          memberId: ActorId.Alice, removedBy: ActorId.Owner,
        }, false);
      }
    }
    yield* readStream(subject, from, deadline);
  }
  try {
    await test.post(ActorId.Alice, 'private-turn');
    const reads = vi.spyOn(nats.store, 'readStream');
    reads.mockImplementation(removeDuringHistory);
    const start = { threadId: 'private-thread', executionMode: Execution.Restricted };
    const refused = await test.report(ActorId.Alice, 'private-turn', SharedEvent.TurnStarted, start);
    assert.equal(test.link.rejection, undefined);
    assert.equal(removed, true);
    assert.equal(test.link.rejection, undefined);
    assert.equal(test.link.socket.readyState, WebSocket.OPEN);
    const refusedCheck = expect(refused);
    refusedCheck.toMatchObject({ refused: 'Active silo membership required' });
    refusedCheck.not.toHaveProperty('token');
    refusedCheck.not.toHaveProperty('context');
    reads.mockRestore();
  } finally {
    vi.restoreAllMocks();
    await test.close();
    await restoreAliceMembership();
  }
}
it('refuses credentials and private context when removal arrives during the history read',
  refusesRemovalDuringPrivateHistory);

async function restoreAliceMembership()
{
  const rows = await history(nats.store, 'member-alice', 'test');
  for (const row of rows) {
    if (auth.handler.eventTypes.includes(row.event.type)) {
      await auth.handler.handle(row.event, pgDb(dbs.queue));
    }
  }
  await append('member-alice', SharedEvent.MemberJoined, {
    memberId: ActorId.Alice, invitationId: 'later-invite', role: AccessRole.Member,
    email: 'alice@example.test', displayName: 'Alice',
  });
}

async function refusesAllAssistantRoutesAfterRemoval()
{
  const test = await privateServerFixture('removed-assistant-routes');
  try {
    const assistantId = test.context.assistantId;
    const routes = [
      '/api/assistants',
      `/api/assistants/${assistantId}`,
      `/api/assistants/${assistantId}/changes/create-shared`,
    ];
    assert.equal((await request(HttpMethod.Read, routes[0]!, undefined, ActorId.Alice)).statusCode, 200);
    await append('member-alice', 'member.role_changed', {
      memberId: ActorId.Alice, previousRole: AccessRole.Member, newRole: AccessRole.Admin, changedBy: ActorId.Owner,
    });
    await append('member-alice', 'member.removed', { memberId: ActorId.Alice, removedBy: ActorId.Owner }, false);
    await append('member-alice', 'member.invited', {
      memberId: ActorId.Alice, role: AccessRole.Admin, invitationId: 'assistant-later-invite',
      email: 'alice@example.test', invitedBy: ActorId.Owner,
    }, false);
    const adminAccessCheck = expect(await auth.check(ActorId.Alice, AccessRole.Admin));
    adminAccessCheck.toMatchObject({ allowed: true });
    for (const url of routes) {
      const response = await request(HttpMethod.Read, url, undefined, ActorId.Alice);
      const responseStatusCodeCheck = expect(response.statusCode, `${url}: ${response.body}`);
      responseStatusCodeCheck.toBe(403);
    }
    const before = await nats.store.head('assistant-team-removed-write');
    const payload = { ...creation, commandId: 'removed-create', assistantId: 'team-removed-write' };
    const response = await request(HttpMethod.Write, '/api/assistants', payload, ActorId.Alice);
    const responseStatusCodeCheck = expect(response.statusCode, response.body);
    responseStatusCodeCheck.toBe(403);
    assert.equal(await nats.store.head('assistant-team-removed-write'), before);
  } finally {
    await test.close();
    await restoreAliceMembership();
  }
}
it('refuses every assistant administration route after removal with old SQL and IAM',
  refusesAllAssistantRoutesAfterRemoval);

async function childHistoryFixture(name: string)
{
  const test = await privateServerFixture(name);
  const conversationId = `${name}-child`;
  const parentId = `${name}-parent`;


  const created = { conversationId, createdBy: ActorId.Alice, mode: SessionContext.Agent,
    contextKind: SessionContext.Child, assistantId: test.context.assistantId,
    payingGroupId: `private-${name}`,
    initialJoins: [{ participantId: ActorId.Alice, parentJoinEventId: 'join', parentJoinPosition: 1 }],
    origin: { parentConversationId: parentId, sourceMessageId: 'source', sourcePosition: 2,
      intentEventId: 'intent', intentPosition: 3, requestId: name, firstInputId: `${name}-first` } };
  await append(`conversation-${conversationId}`, 'conversation.created', created, false);
  async function message(id: string, authorId: string, text: string, target = conversationId)
  {
    const content = ({ utterance: text });
    const data = { conversationId: target, authorId, authorKind: MessageField.Human,
      contentType: MessageField.Text, ...content };
    await nats.seed([envelope('test', `conversation-${target}`, SharedEvent.MessagePosted, data, id)]);
  }
  async function report(member: string, turnId: string, type: string)
  {
    const extra = { conversationId, threadId: `${turnId}-thread`, executionMode: Execution.Restricted,
      ...(type === SharedEvent.TurnStarted ? { sharingClass: 'shared_only' } : {}),
      ...(type === SharedEvent.MessageCompleted ? { messageId: 'reply', text: 'Shared answer' } : {}) };
    return test.report(member, turnId, type, extra);
  }
  return { ...test, conversationId, parentId, created, message, childReport: report };
}

async function sharesOnlyChildHistory()
{
  const test = await childHistoryFixture('shared-history');
  const privateReader = vi.spyOn(privateHistory, 'privateContext');
  try {
    await test.post(ActorId.Alice, 'private-alice', 'alice-private-canary');
    await test.post(ActorId.Bob, 'private-bob', 'bob-private-canary');
    await test.message('source', ActorId.Alice, 'Reviewed source', test.parentId);
    await test.message('other-source-author', ActorId.Alice, 'parent-author-canary', test.parentId);
    await test.message('other-parent', ActorId.Bob, 'parent-other-canary', test.parentId);
    const firstId = test.created.origin.firstInputId;
    await test.message(firstId, ActorId.Alice, 'Reviewed source');
    const reads = vi.spyOn(nats.store, 'readStream');
    const appends = vi.spyOn(nats.store, 'append');
    const first = await test.childReport(ActorId.Alice, firstId, SharedEvent.TurnStarted);
    const firstCheck = expect(first);
    firstCheck.toHaveProperty('token');
    firstCheck.not.toHaveProperty('context');
    const turnAppendIndex = appends.mock.calls.findIndex(isTurnAppend);
    const saved = appends.mock.invocationCallOrder[turnAppendIndex]!;
    let historyAfterAdmission = false;
    for (const [index, call] of reads.mock.calls.entries()) {
      if (call[0] === `conversation-${test.parentId}`) {
        assert.equal(call[1], test.created.origin.intentPosition);
      } else if (call[0].startsWith('conversation-')) {
        assert.equal(call[0], `conversation-${test.conversationId}`);
      }
      if (call[0] === `conversation-${test.conversationId}`
        && reads.mock.invocationCallOrder[index]! > saved) {
        historyAfterAdmission = true;
        const callDeadlineCheck = expect(call[2]);
        callDeadlineCheck.toBeGreaterThan(performance.now());
        callDeadlineCheck.toBeLessThanOrEqual(performance.now() + 10_000);
      }
    }
    assert.equal(historyAfterAdmission, true);
    await test.childReport(ActorId.Alice, firstId, SharedEvent.MessageCompleted);
    await test.childReport(ActorId.Alice, firstId, SharedEvent.TurnCompleted);
    await test.message('shared-next', ActorId.Bob, 'Next question');
    const next = await test.childReport(ActorId.Bob, 'shared-next', SharedEvent.TurnStarted);
    const nextCheck = expect(next);
    nextCheck.toHaveProperty('token');
    nextCheck.toMatchObject({ context: { exchanges: [{ member: 'Reviewed source',
      assistant: ['Shared answer'] }], omittedExchanges: 0 } });
    const retry = await test.childReport(ActorId.Bob, 'shared-next', SharedEvent.TurnStarted);
    const retryContextCheck = expect(retry?.['context']);
    retryContextCheck.toEqual(next?.['context']);
    const privateReaderCheck = expect(privateReader);
    privateReaderCheck.not.toHaveBeenCalled();
    const rows = await history(nats.store, `conversation-${test.conversationId}`, 'test');
    function isFirstInput(row: typeof rows[number])
    {
      return row.event.id === firstId;
    }
    const firstMessage = rows.find(isFirstInput)!;
    const conversation: AgentSession = { ...test.created,
      createdAt: firstMessage.event.time, assistantKind: AssistantKind.Team };
    const frame = turnMessage(conversation, rows, [], firstMessage, Execution.Restricted);
    const frameCheck = expect(frame);
    frameCheck.toMatchObject({ text: 'Reviewed source', sharingClass: 'shared_only' });
    const textEvents: readonly string[] = [SharedEvent.MessagePosted, SharedEvent.MessageCompleted];
    const savedText: string[] = [];
    for (const row of rows) {
      if (textEvents.includes(row.event.type)) {
        savedText.push(conversationUtteranceSchema.parse(row.event.data));
      }
    }
    const exposed = JSON.stringify([test.frames, frame, rows, savedText]);
    const exposedCheck = expect(exposed);
    exposedCheck.not.toMatch(/private-canary|parent-author-canary|parent-other-canary/u);
    const contextTextCheck = expect(JSON.stringify(next?.['context']));
    contextTextCheck.not.toMatch(/alice|bob|example.test/u);
  } finally {
    vi.restoreAllMocks();
    await test.close();
  }
}
it('delivers only child exchanges after admission and point-reads the parent intent',
  sharesOnlyChildHistory);

async function refusesMismatchedSharedHistory(sharedCreation: boolean)
{
  const name = `history-mismatch-${sharedCreation}`;
  const test = await childHistoryFixture(name);
  const conversationId = sharedCreation ? test.conversationId : `${name}-alice`;
  const turnId = test.created.origin.firstInputId;
  const privateReader = vi.spyOn(privateHistory, 'privateContext');
  try {
    await test.message(turnId, ActorId.Alice, 'Input', conversationId);
    const binding = { assistantId: test.context.assistantId, computerId: test.context.computerId,
      conversationId, turnId, requesterId: ActorId.Alice,
      threadId: `${turnId}-thread`, task: 'chat_turn', payingGroupId: `private-${name}`,
      executionMode: Execution.Restricted, ...(sharedCreation ? {} : { sharingClass: 'shared_only' }) };
    await append(`computer-${test.context.assistantId}`, turnStarted, binding, false);
    const extra = { conversationId, threadId: binding.threadId, executionMode: Execution.Restricted,
      ...(sharedCreation ? { sharingClass: 'shared_only' } : {}) };
    const ack = await test.report(ActorId.Alice, turnId, SharedEvent.TurnStarted, extra);
    const ackCheck = expect(ack);
    ackCheck.toMatchObject({ refused: 'Turn context mismatch' });
    ackCheck.not.toHaveProperty('token');
    ackCheck.not.toHaveProperty('context');
    const privateReaderCheck = expect(privateReader);
    privateReaderCheck.not.toHaveBeenCalled();
    const rows = await history(nats.store, `computer-${test.context.assistantId}`, 'test');
    const lastEventCheck = expect(rows.at(-1)?.event);
    lastEventCheck.toMatchObject({ type: SharedEvent.ComputerClosed,
      data: { turnId, status: WorkStatus.Failed } });
  } finally {
    vi.restoreAllMocks();
    await test.close();
  }
}
const mismatchedHistory = it.each([true, false]);
mismatchedHistory('fails a saved class mismatch without a private fallback, child=%s',
  refusesMismatchedSharedHistory);

const refusedChildReports = [
  { type: SharedEvent.MessageDelta, extra: { messageId: 'reply', text: 'Must not be saved' } },
  { type: SharedEvent.MessageCompleted, extra: { messageId: 'reply', text: 'Must not be saved' } },
  { type: SharedEvent.OutputLost, extra: {} },
  { type: SharedEvent.TurnCompleted, extra: {} },
  { type: SharedEvent.TurnFailed, extra: { previousSequence: 0 } },
];

async function rejectsOutputForRefusedChild(testCase: typeof refusedChildReports[number])
{
  const name = `refused-child-${testCase.type.replaceAll('.', '-')}`;
  const test = await childHistoryFixture(name);
  const turnId = `${name}-input`;
  try {
    await test.message(turnId, ActorId.Alice, 'Question');
    await append(`conversation-${test.conversationId}`, 'conversation.closed', {
      conversationId: test.conversationId, closedBy: ActorId.Alice });
    const refused = await test.childReport(ActorId.Alice, turnId, SharedEvent.TurnStarted);
    const refusedCheck = expect(refused);
    refusedCheck.toEqual({ type: SessionFrame.Ack, sequence: 1, refused: 'Conversation is closed' });
    const beforeReport = await nats.store.head();
    const closed = socketClose(test.link.socket);
    const extra = { conversationId: test.conversationId, threadId: `${turnId}-thread`,
      executionMode: Execution.Restricted, ...testCase.extra };
    assert.equal(await test.report(ActorId.Alice, turnId, testCase.type, extra), undefined);
    assert.equal((await closed)[0], 1008);
    assert.equal(await nats.store.head(), beforeReport);
  } finally {
    await test.close();
  }
}
const refusedReports = it.each(refusedChildReports);
refusedReports(
  'rejects $type with invalid output or sequence after a shared child refusal',
  rejectsOutputForRefusedChild);

async function acceptsLateSharedChildFailureAfterCleanup()
{
  const test = await childHistoryFixture('late-shared-close');
  const turnId = 'late-shared-close-input';
  try {
    await test.message(turnId, ActorId.Alice, 'Queued question');
    await append(`conversation-${test.conversationId}`, 'conversation.closed', {
      conversationId: test.conversationId, closedBy: ActorId.Alice,
    });
    const rows = await chatHistory(nats.store, 'test', test.conversationId);
    const computerRows = await history(nats.store, `computer-${test.context.assistantId}`, 'test');
    const assistant = assistantSnapshot(computerRows, AssistantKind.Team, 'test');
    function connection()
    {
      const link = { socket: test.link.socket, connectionId: 1,
        sentStops: new Map<string, number>() };
      return Promise.resolve(link);
    }
    const closedChat = { conversationId: test.conversationId,
      assistantId: test.context.assistantId, rows, assistant };
    await cleanClosedConversation(chat!, closedChat, new Set<string>(), connection);

    const start = await test.childReport(ActorId.Alice, turnId, SharedEvent.TurnStarted);
    const startCheck = expect(start);
    startCheck.toEqual({ type: SessionFrame.Ack, sequence: 1, refused: 'Conversation is closed' });
    const failure = await test.report(ActorId.Alice, turnId, SharedEvent.TurnFailed, {
      conversationId: test.conversationId, threadId: `${turnId}-thread`,
      executionMode: Execution.Restricted,
    });
    const failureCheck = expect(failure);
    failureCheck.toEqual({ type: SessionFrame.Ack, sequence: 2 });
    assert.equal(test.link.socket.readyState, WebSocket.OPEN);

    await test.post(ActorId.Bob, 'late-shared-close-bob-input');
    const bobStart = await test.report(ActorId.Bob, 'late-shared-close-bob-input',
      SharedEvent.TurnStarted, { threadId: 'bob-thread', executionMode: Execution.Restricted });
    const bobStartCheck = expect(bobStart);
    bobStartCheck.toHaveProperty('token');
    const bobEnd = await test.report(ActorId.Bob, 'late-shared-close-bob-input',
      SharedEvent.TurnCompleted);
    const bobEndCheck = expect(bobEnd);
    bobEndCheck.toEqual({ type: SessionFrame.Ack, sequence: 4 });
    assert.equal(test.link.socket.readyState, WebSocket.OPEN);
  } finally {
    await test.close();
  }
}
it('keeps a shared bridge open when a late child start follows close cleanup',
  acceptsLateSharedChildFailureAfterCleanup);
const closedChildTurns = it.each(['conversation', 'participation']);
closedChildTurns(
  'accepts a refused shared child failure and replay after %s closure on the real channel',
  refusesSharedChildWithoutDisconnecting);
