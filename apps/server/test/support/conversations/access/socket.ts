/** @file Observe a chat subscription, count reads and pause the first history request. */

import { once } from 'node:events';
import { WebSocket } from 'ws';

import { until } from '@opencrane/authz-fixture';
import { conversations } from '@opencrane/projections-conversations-feed';
import { chatMessageSchema } from '@opencrane/protocol-chat-feed';

import { attachWebSocketServer } from '../../../../src/realtime/websocket.ts';
import { socketInbox } from '../../sockets/socket-inbox.ts';
import {
  ActorId, AssistantKind, SessionFrame, SessionContext, SharedEvent,
} from '../../../conversations/examples.ts';
import { conversationTopic } from '../../../conversations/direct/examples.ts';
import { afterRecovery } from './examples.ts';
import { fixture } from './installation.ts';

type Fixture = Awaited<ReturnType<typeof fixture>>;

/** Subscribe as the selected person and track why the connection closes. */
export async function openChatSocket(context: Fixture, conversationId: string, waitReady = true,
  memberId: string = ActorId.Alice)
{
  const { frames: received, receive } = socketInbox(chatMessageSchema);
  const address = await context.app.listen({ host: '127.0.0.1', port: 0 });
  const realtime = { feed: context.feed, binding: context.options.binding,
    chat: context.options };
  const wss = attachWebSocketServer(context.app.server, context.app.log, context.config, realtime);
  const connectionOptions = { headers: context.headers(memberId) };
  const socket = new WebSocket(`${address.replace('http:', 'ws:')}/ws`, connectionOptions);
  socket.on('message', receive);
  let code: number | undefined;
  let reason: string | undefined;

  /** Keep both parts of the refusal for the assertion after disconnection. */
  function rememberClose(value: number, closeReason: Buffer)
  {
    code = value;
    reason = closeReason.toString();
  }
  socket.on('close', rememberClose);

  /** Return the code observed on the socket at the time of the check. */
  function closeCode()
  {
    return code;
  }

  /** Return the explanation Server sent before ending the connection. */
  function closeReason()
  {
    return reason;
  }
  await once(socket, 'open');
  const subscription = { type: SessionFrame.Subscribe, topic: conversationTopic, conversationId, since: 0 };
  socket.send(JSON.stringify(subscription));

  /** Identify when Server has caught up with the requested history. */
  function ready()
  {
    return received.some(isReady);
  }
  if (waitReady)
    await until(ready);

  /** Release the listeners and services opened for this test. */
  async function close()
  {
    socket.terminate();

    /** Wait for the test listener to stop accepting clients. */
    function closeServer(resolve: () => void)
    {
      wss.close(resolve);
    }
    await new Promise<void>(closeServer);
  }
  return { socket, received, close, closeCode, closeReason };
}

/** Start a conversation whose readers depend on team membership. */
export async function openTeamAssistantChat(context: Fixture, conversationId: string)
{
  await context.append('team-sales', 'team.created', {
    teamId: 'sales', name: 'Sales', createdBy: ActorId.Alice,
  });
  await context.append('team-sales', 'team.member_added', {
    teamId: 'sales', memberId: ActorId.Alice, addedBy: ActorId.Alice,
  });
  await context.append('assistant-shared', SharedEvent.AssistantCreated, {
    assistantId: 'shared', kind: AssistantKind.Team, ownerId: 'sales', payingGroupId: 'sales',
  });

  await context.append(`conversation-${conversationId}`, SharedEvent.ConversationCreated, {
    conversationId, createdBy: ActorId.Alice, mode: SessionContext.Agent,
    assistantId: 'shared', payingGroupId: 'sales',
  });
  await context.runner.run(conversations);
  return openChatSocket(context, conversationId);
}

/** Count the history reads caused by an idle subscription. */
export function countStoreReads(context: Fixture)
{
  const originalReadStream = context.options.store.readStream.bind(context.options.store);
  const originalHead = context.options.store.head.bind(context.options.store);
  const counts = { readStream: 0, head: 0 };

  /** Count whole conversation reads while returning the original events. */
  async function* readStream(subject: string, fromSequence?: number, deadline?: number)
  {
    counts.readStream++;
    yield* originalReadStream(subject, fromSequence, deadline);
  }

  /** Check each request for a position against the real event store. */
  async function head(subject?: string, deadline?: number)
  {
    counts.head++;
    return originalHead(subject, deadline);
  }
  context.options.store.readStream = readStream;
  context.options.store.head = head;
  return counts;
}

/** Hold the first chat query so the test can change access before it returns. */
export function pauseFirstHistoryRead(fixture: Fixture)
{
  const originalDb = fixture.options.db;
  let paused = false;
  let release!: () => void;
  let started!: () => void;

  /** Let the caller release the pending read. */
  function saveRelease(resolve: () => void)
  {
    release = resolve;
  }

  /** Let the caller wait until the first read is pending. */
  function saveStarted(resolve: () => void)
  {
    started = resolve;
  }
  const gate = new Promise<void>(saveRelease);
  const reached = new Promise<void>(saveStarted);
  type HistoryRow = Awaited<ReturnType<typeof originalDb.query>>['rows'][number];

  /** Run the original query and keep its result pending only on the first history read. */
  async function query<Row extends HistoryRow, Args extends Parameters<typeof originalDb.query>>(
    ...args: Args
  )
  {
    const result = await originalDb.query<Row>(args[0], args[1]);
    const sql = args[0];
    if (!paused && sql.startsWith('SELECT * FROM conversation_feed')) {
      paused = true;
      started();
      await gate;
    }
    return result;
  }
  fixture.options.db = { query };
  return { reached, release };
}

/** Recognise the first frame that confirms the subscription. */
export function isReady(message: ReturnType<typeof chatMessageSchema.parse>)
{
  return message.type === SessionFrame.Ready;
}

/** Recognise a subscription refusal after the member loses access. */
export function isRefused(message: ReturnType<typeof chatMessageSchema.parse>)
{
  return message.type === SessionFrame.Refused;
}

/** Wait for the first definitive subscription reply. */
export function isReadyOrRefused(message: ReturnType<typeof chatMessageSchema.parse>)
{
  return isReady(message) || isRefused(message);
}

/** Find the first event delivered after access catches up. */
export function hasRecoveredMessage(message: ReturnType<typeof chatMessageSchema.parse>)
{
  return message.type === SessionFrame.Event && message.row?.data.text === afterRecovery;
}
