/** @file Check that a refused turn survives a Computer restart without a duplicate notice or charge. */

import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { expect, it, vi } from 'vitest';
import { WebSocket } from 'ws';
import { z } from 'zod';

import { encodeSession } from '@opencrane/auth-sessions';
import { until } from '@opencrane/authz-fixture';
import { BudgetActor } from '@opencrane/models/budget-actor';
import { conversations } from '@opencrane/projections-conversations-feed';
import { chatFeedSchema, chatMessageSchema } from '@opencrane/protocol-chat-feed';
import { history } from '@opencrane/computers-lifecycle';

import { computerChannel } from '../../../../computer/test/support/bridge/channel.ts';
import { connectBridge } from '../../../src/chat/bridge.ts';
import { reportPosition } from '../../../src/chat/reports/reports.ts';
import { attachWebSocketServer } from '../../../src/realtime/websocket.ts';
import { viewFixture } from '../../support/viewing/view-fixture.ts';
import {
  WorkStatus, ActorId, AssistantKind, BridgeCommand, Execution, MessageField, SessionContext,
  SessionFrame, SharedEvent,
} from '../../conversations/examples.ts';

type ChatView = Awaited<ReturnType<typeof viewFixture>>;
type ChatFrame = z.infer<typeof chatMessageSchema>;
type SavedRows = Awaited<ReturnType<typeof history>>;
type HeadersForMember = { cookie: string; origin: string };

const noticeTimeoutMs = 3000;
const credentialLifetimeMs = 60_000;
const millisecondsPerSecond = 1000;
const sessionLifetimeSeconds = 3600;
const internalError = 1011;
const closeDetails = z.tuple([z.number(), z.instanceof(Buffer)]);
const eventHeader = z.object({ type: z.string() });
const failedTurn = z.object({
  status: z.literal(WorkStatus.Failed), turnId: z.string(), budgetStopId: z.string(),
});
const groupBudget = 'paying_group';
const decisionRecorded = 'decision.recorded';
const refusedTurn = 'deny';
const budgetExhausted = 'budget_exhausted';
const reservedFunds = 'budget.reserved';
const installation = 'test';
const conversationStream = 'conversation-private';
const computerStream = 'computer-shared';
const teamId = 'team';
const dailyLimitCents = 2_000;
const budgetLimitCents = 20_000;
const teamStream = 'team-team';
const allDecisions = 'decision-*';
const assistantId = 'shared';
const conversationId = 'private';
const computerId = 'computer';
const userMessage = 'Please continue';
const budgetStream = 'budget-test';

/** Fail if a refused request tries to start a desktop. */
function noDesktop(): Promise<never>
{
  return Promise.reject(new Error('No desktop is needed'));
}

/** Record a team, its shared assistant and one private request. */
async function prepareTeam(view: ChatView)
{
  const team = { teamId, name: 'Team', createdBy: ActorId.Alice };
  await view.append(teamStream, 'team.created', team, true);
  const member = { teamId, memberId: ActorId.Alice, addedBy: ActorId.Alice };
  await view.append(teamStream, 'team.member_added', member, true);
  const assistant = { assistantId, ownerId: teamId, kind: AssistantKind.Team,
    payingGroupId: teamId };
  await view.append('assistant-shared', SharedEvent.AssistantCreated, assistant, true);
  const computer = { assistantId, computerId, generation: 1 };
  await view.append(computerStream, SharedEvent.ComputerClaimed, { ...computer, tokenId: 'token:test' });
  await view.append(computerStream, SharedEvent.ComputerReady, computer);
  const conversation = { conversationId, assistantId,
    createdBy: ActorId.Alice, mode: SessionContext.Agent, payingGroupId: teamId };
  await view.append(conversationStream, SharedEvent.ConversationCreated, conversation, true);

  const content = { utterance: userMessage };
  const message = { conversationId, authorId: ActorId.Alice, authorKind: MessageField.Human,
    contentType: MessageField.Text, ...content };
  return view.append(conversationStream, SharedEvent.MessagePosted, message);
}


/** Keep the report journal while replacing the Computer channel. */
function restartableComputer(directory: string)
{
  const privateClosed = Promise.withResolvers<void>();

  /** Permit thread setup and fail on any attempt to execute the refused turn. */
  function rpc(method: string)
  {
    if (method !== BridgeCommand.ThreadStart)
      throw new Error('Refused work must never execute');
    const thread = { id: 'private-thread', ephemeral: true, path: null, environments: [] };
    return Promise.resolve({ thread });
  }

  /** Tell the bridge the private Computer session has closed. */
  function closePrivate()
  {
    privateClosed.resolve();
  }

  /** Give the bridge a session that cannot perform model work. */
  function privateSession()
  {
    return Promise.resolve({ rpc, close: closePrivate, closed: privateClosed.promise });
  }

  /** Provide an unexpired credential for both connections. */
  function credential()
  {
    return { value: 'computer-pass', expiresAt: Date.now() + credentialLifetimeMs };
  }
  const grants: string[] = [];

  /** Collect every attempted grant so the test can rule out execution. */
  function grant(_thread: string, _conversation: string, token: string)
  {
    if (token)
      grants.push(token);
    return Promise.resolve();
  }
  const driver = { rpc, privateSession, credential, grant, journal: `${directory}/reports` };
  const bridge = computerChannel(driver);
  return { bridge, grants };
}

/** Open a live subscription before issuing the refused turn. */
async function joinConversation(memberSocket: WebSocket)
{
  const received: ChatFrame[] = [];

  /** Check each WebSocket frame against the chat contract. */
  function receive(raw: Buffer)
  {
    received.push(chatMessageSchema.parse(JSON.parse(raw.toString())));
  }
  memberSocket.on('message', receive);
  await once(memberSocket, 'open');
  const subscribe = { type: SessionFrame.Subscribe, topic: 'conversation',
    conversationId, since: 0 };
  memberSocket.send(JSON.stringify(subscribe));

  /** Identify the confirmation for the live subscription. */
  function isReady(message: typeof received[number])
  {
    return message.type === SessionFrame.Ready;
  }

  /** Wait for the confirmation before starting work. */
  function memberReady()
  {
    return received.some(isReady);
  }
  await until(memberReady, noticeTimeoutMs);
  return received;
}

/** Allow the Computer report to save while the decision log is unavailable. */
function saveWithoutDecision(view: ChatView)
{
  const append = view.nats.store.append.bind(view.nats.store);

  /** Interrupt only the attempt to save the budget notice. */
  async function failDecision(command: Parameters<typeof append>[0])
  {
    const event = eventHeader.parse(command.event);
    if (event.type === decisionRecorded)
      throw new Error('Decision save unavailable');
    return append(command);
  }
  const writes = vi.spyOn(view.nats.store, 'append');
  writes.mockImplementation(failDecision);
  return writes;
}

/** Read the close code before a failed write disconnects the bridge. */
async function closeCode(socket: WebSocket)
{
  const details = closeDetails.parse(await once(socket, 'close'));
  return details[0];
}

/** Require the failed Computer turn and its budget stop before any decision is saved. */
async function initialClosure(view: ChatView, turnId: string)
{
  assert.equal(await reportPosition(view.nats.store, installation, computerId), 1);
  const historyCheck = expect(await history(view.nats.store, allDecisions));
  historyCheck.toEqual([]);
  const lifecycle = await history(view.nats.store, computerStream);
  const terminal = lifecycle.at(-1)?.event;
  assert.ok(terminal);
  assert.equal(terminal.type, SharedEvent.ComputerClosed);
  const evidence = failedTurn.parse(terminal.data);
  assert.equal(evidence.turnId, turnId);
  return lifecycle;
}

/** Match the saved refusal to both the live notice and the reloaded chat. */
async function checkNotice(
  view: ChatView, turnId: string, received: ChatFrame[], headers: HeadersForMember,
)
{
  const reports = await history(view.nats.store, conversationStream);

  /** Keep only rows that came from the Computer. */
  function isReport(row: typeof reports[number])
  {
    return row.event.report !== undefined;
  }

  /** Compare the order in which the Computer reported the turn. */
  function reportType(row: typeof reports[number])
  {
    return row.event.type;
  }
  const savedReports = reports.filter(isReport);
  const savedReportsCheck = expect(savedReports.map(reportType));
  savedReportsCheck.toEqual([SharedEvent.TurnStarted, SharedEvent.TurnFailed]);
  const decisions = await history(view.nats.store, allDecisions);
  assert.equal(decisions.length, 1);
  const decision = decisions[0]?.event;
  assert.ok(decision);
  const dataCheck = expect(decision.data);
  dataCheck.toMatchObject({ conversationId,
    turnId, requesterId: ActorId.Alice, assistantId,
    route: 'model', outcome: refusedTurn, reason: budgetExhausted });
  await view.runner.run(conversations);

  /** Recognise the budget decision among live chat updates. */
  function isNotice(message: typeof received[number])
  {
    return message.type === SessionFrame.Event && message.row?.type === decisionRecorded;
  }

  /** Wait for the live update before checking the reloaded history. */
  function noticeArrived()
  {
    return received.some(isNotice);
  }
  await until(noticeArrived, noticeTimeoutMs);
  const notices = received.filter(isNotice);
  const noticesCheck = expect(notices);
  noticesCheck.toMatchObject([{ row: { id: decision.id,
    data: { turnId, reason: budgetExhausted } } }]);
  const request = { url: '/api/conversations/private/messages', headers };
  const reload = await view.app.inject(request);
  assert.equal(reload.statusCode, 200);
  const feed = chatFeedSchema.parse(reload.json());

  /** Recognise the same decision in the saved chat. */
  function isSavedNotice(row: typeof feed.rows[number])
  {
    return row.type === decisionRecorded;
  }
  const reloadedNotices = expect(feed.rows.filter(isSavedNotice));
  reloadedNotices.toMatchObject([{ id: decision.id,
    data: { turnId, reason: budgetExhausted } }]);
  return decisions;
}

/** Wait for a reply after the second reconnect before checking history. */
async function receivedPong(socket: WebSocket): Promise<void>
{
  await once(socket, 'pong');
}

/** Rule out a second decision, another closure, a grant or a charge. */
async function verifyReplay(
  view: ChatView, lifecycle: SavedRows, decisions: SavedRows, grants: string[],
)
{
  const afterRestart = expect(await history(view.nats.store, allDecisions));
  afterRestart.toEqual(decisions);
  const savedComputer = expect(await history(view.nats.store, computerStream));
  savedComputer.toEqual(lifecycle);
  const budget = await history(view.nats.store, budgetStream);

  /** Identify a charge reserved for the refused turn. */
  function isReservation(row: typeof budget[number])
  {
    return row.event.type === reservedFunds;
  }
  const reservations = expect(budget.filter(isReservation));
  reservations.toEqual([]);
  const grantsCheck = expect(grants);
  grantsCheck.toEqual([]);
}

/** Reconnect twice after the interrupted decision write and check what the member sees. */
async function recoversNoticeAfterComputerRestart()
{
  const view = await viewFixture(noDesktop);
  const directory = await mkdtemp(`${tmpdir()}/budget-restart-`);
  const { bridge, grants } = restartableComputer(directory);
  const { server, listen } = bridge;
  let channel = bridge.channel;
  let link: Awaited<ReturnType<typeof connectBridge>> | undefined;
  let memberSocket: WebSocket | undefined;
  let sockets: ReturnType<typeof attachWebSocketServer> | undefined;
  try {
    const actor = new BudgetActor(view.nats.store, installation);
    await actor.start(dailyLimitCents, budgetLimitCents, teamId);
    const ceiling = { scope: groupBudget, scopeId: teamId,
      ceilingCents: 0, setBy: ActorId.Alice } as const;
    await actor.configure(ceiling);
    const message = await prepareTeam(view);
    await view.runner.run(conversations);
    const session = { sub: ActorId.Alice, orgId: 'org-test', roles: [], authTime: 0,
      exp: Math.floor(Date.now() / millisecondsPerSecond) + sessionLifetimeSeconds };
    const headers = { cookie: `${view.config.cookieName}=${encodeSession(view.config, session)}`,
      origin: new URL(view.config.redirectUri).origin };
    const options = {
      silo: installation, store: view.nats.store, db: view.db,
      binding: view.binding, feed: view.feed,
    };
    const realtime = { feed: view.feed, binding: view.binding, chat: options };
    sockets = attachWebSocketServer(view.app.server, view.app.log, view.config, realtime);
    const address = await view.app.listen({ host: '127.0.0.1', port: 0 });
    memberSocket = new WebSocket(`${address.replace('http:', 'ws:')}/ws`, { headers });
    const received = await joinConversation(memberSocket);
    const computerAddress = await listen();
    const input = { computerId, assistantId, bearer: 'computer-pass',
      url: `ws://127.0.0.1:${computerAddress.port}/bridge` };
    const writes = saveWithoutDecision(view);
    link = await connectBridge(options, input);
    const closed = closeCode(link.socket);
    const turn = { type: SessionFrame.Turn, id: message.id, conversationId,
      assistantId, requesterId: ActorId.Alice, executionMode: Execution.Restricted,
      text: userMessage, token: 'preparing', expiresAt: Date.now() + credentialLifetimeMs };
    link.socket.send(JSON.stringify(turn));
    assert.equal(await closed, internalError);
    await link.settled();
    const lifecycle = await initialClosure(view, message.id);
    await channel.close();
    channel = bridge.restore();
    writes.mockRestore();
    await actor.configure({ ...ceiling, ceilingCents: budgetLimitCents });
    link = await connectBridge(options, input);

    /** Wait until the Server has saved both Computer reports. */
    async function terminalSaved()
    {
      return await reportPosition(view.nats.store, installation, computerId) === 2;
    }
    await until(terminalSaved, noticeTimeoutMs);
    await link.settled();
    const decisions = await checkNotice(view, message.id, received, headers);
    link.socket.terminate();
    await once(link.socket, 'close');
    await link.settled();
    await channel.close();
    channel = bridge.restore();
    link = await connectBridge(options, input);
    const pong = receivedPong(link.socket);
    link.socket.ping();
    await pong;
    await link.settled();
    await verifyReplay(view, lifecycle, decisions, grants);
  } finally {
    vi.restoreAllMocks();
    memberSocket?.terminate();
    sockets?.close();
    link?.socket.terminate();
    await link?.settled();
    await channel.close();
    server.close();
    await view.close();
    await rm(directory, { recursive: true, force: true });
  }
}
it('recovers the budget notice after a restricted computer restarts with a failed decision save',
  recoversNoticeAfterComputerRestart);
