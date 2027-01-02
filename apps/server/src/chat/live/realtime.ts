/** @file Send new messages while the member can still read the conversation. */
import { subscribePrivateOutput } from './private-output.ts';
import type { WebSocket } from 'ws';
import type { AuthConfig } from '@opencrane/auth/config';
import type { SessionData } from '@opencrane/auth-sessions';
import { validChatSession } from '@opencrane/conversations-sessions-access/authentication';
import { chatMessageSchema } from '@opencrane/protocol-chat-feed';
import type { ChatRow } from '@opencrane/protocol-chat-feed/types';
import { AuthorityApplying } from '@opencrane/people-access/paying-group';
import { chatSubscriptionAccess } from '@opencrane/conversations-participation/subscription';
import { isChatRefused } from '@opencrane/conversations-participation/chat-refusals';
import { chatRows } from './history.ts';
import { isPublicChatId } from '@opencrane/conversations-sessions-access/public-id';
import type { ChatOptions } from '../options.ts';

type Mode = 'agent_session' | 'direct' | 'group';
interface Subscription {
  socket: WebSocket;
  session: SessionData;
  config: AuthConfig;
  options: ChatOptions;
  conversationId: string;
  position: number;
  generation: number;
  computerPosition?: number;
  mode?: Mode;
  running: boolean;
  ready: boolean;
  accessPassed: boolean;
  memberId?: string;
  privateSubscribed?: boolean;
  computerState: Awaited<ReturnType<typeof chatRows>>['computerState'] | '';
  computerRecovered: boolean;
  computerLostAt: string | undefined;
  dispatcherReady: boolean;
  checking: boolean;
  joinPosition?: number;
  accessVersion?: number;
  applyingSince?: number;
  access?: Awaited<ReturnType<typeof chatSubscriptionAccess>>;
}

/** Allow one conversation subscription on each socket. */
export function conversationSubscription(
  socket: WebSocket, session: SessionData, config: AuthConfig, options?: ChatOptions,
) {
  let started = false;
  return subscribe;

  /** Check the conversation id before starting to poll it. */
  async function subscribe(conversationId: string, since: number, requestedGeneration?: number) {
    if (started || !options) {
      socket.close(1008);
      return;
    }
    started = true;
    const state: Subscription = {
      socket, session, config, options, conversationId, position: since,
      generation: requestedGeneration ?? 0, running: false, checking: false,
      ready: false, accessPassed: false, computerState: '', computerRecovered: false,
      computerLostAt: undefined, dispatcherReady: true,
    };
    if (!isPublicChatId(conversationId)) {
      refuse(state);
      return;
    }
    /** Start the next pass without holding up the timer. */
    function poll() {
      void drain(state);
    }
    const timer = setInterval(poll, 100);
    timer.unref();
    /** End the polling when the socket closes. */
    function stop() {
      clearInterval(timer);
    }
    socket.once('close', stop);
    await drain(state);
  }
}

/** Check the session and membership separately from slow content reads. */
async function pollAccess(state: Subscription): Promise<Mode | undefined> {
  const { socket, options, conversationId, session, config } = state;
  if (state.checking || socket.readyState !== socket.OPEN) return;
  state.checking = true;
  const deadline = performance.now() + 1500;
  /** Close the socket when its access cannot be confirmed in time. */
  function expire() {
    // Leave time for polling and the close handshake inside the two-second removal bound.
    socket.close(1013);
  }
  const watchdog = setTimeout(expire, 1500);
  try {
    if (!validChatSession(session, config, options)) {
      refuse(state);
      return;
    }
    if (!state.access) {
      const memberId = await options.feed.memberId(options.silo, config.issuerUrl, session.sub);
      if (!memberId) {
        refuse(state);
        return;
      }
      state.memberId = memberId;
      state.access = await chatSubscriptionAccess(options, memberId, conversationId, deadline);
    }
    const access = await state.access(deadline);
    state.joinPosition = access.historyPosition;
    state.accessVersion = access.accessPosition;
    const mode = access.mode;
    state.accessPassed = true;
    if (!state.privateSubscribed && state.memberId) {
      /** Confirm that the session and its socket are still usable. */
      function current() {
        return validChatSession(session, config, options) && socket.readyState === socket.OPEN;
      }
      /** Recheck the reader's access immediately before a private reply is sent. */
      async function confirm() {
        if (!current() || !state.access) return false;
        await state.access(performance.now() + 1500);
        return current();
      }
      const subscriber = { store: options.store, silo: options.silo,
        memberId: state.memberId, conversationId, socket, current, confirm };
      subscribePrivateOutput(subscriber);
      state.privateSubscribed = true;
    }
    delete state.applyingSince;
    return mode;
  } catch (error) {
    if (state.accessPassed && error instanceof AuthorityApplying) {
      closeAfterLongApplyWait(state);
      return;
    }
    if (error instanceof Error && isChatRefused(error))
      refuse(state);
    else
      socket.close(1013);
    return;
  } finally {
    clearTimeout(watchdog);
    state.checking = false;
  }
}

/** Allow a short wait while saved permission changes take effect. */
function closeAfterLongApplyWait(state: Subscription) {
  const now = performance.now();
  if (state.applyingSince === undefined) {
    state.applyingSince = now;
    return;
  }
  if (now - state.applyingSince >= 5000) state.socket.close(1013);
}

/** Send the waiting pages, checking access again before each one. */
async function drain(state: Subscription) {
  // Keep checking removals while a slow content read is still waiting.
  const mode = await pollAccess(state);
  if (!mode || state.running || state.socket.readyState !== state.socket.OPEN) return;
  state.running = true;
  let position: Awaited<ReturnType<typeof conversationPosition>> | undefined;
  try {
    while (state.socket.readyState === state.socket.OPEN) {
      const version = state.accessVersion;
      const content = await loadContent(state, mode, position);
      if (!content) return;
      position = content.position;
      const confirmed = await pollAccess(state);
      if (!confirmed || version !== state.accessVersion) return;
      if (state.socket.readyState !== state.socket.OPEN) return;
      state.mode = mode;
      state.computerPosition = content.position.computerPosition;
      sendRows(state, content.result, content.stops);
      if (content.result.rows.length < 100) return;
    }
  } catch {
    state.socket.close(1013);
  } finally {
    state.running = false;
  }
}

/** Read one page within a single time limit. */
async function loadContent(state: Subscription, mode: Mode,
  previousPosition: Awaited<ReturnType<typeof conversationPosition>> | undefined) {
  const expired = Promise.withResolvers<never>();
  /** Stop waiting for content once the shared time limit has passed. */
  function expire() {
    expired.reject(new Error('Chat history unavailable'));
  }
  // Bound all content reads together, separately from the short access checks.
  const timer = setTimeout(expire, 10_000);
  try {
    return await Promise.race([readContent(), expired.promise]);
  } finally {
    clearTimeout(timer);
  }

  /** Skip the read when nothing the member can see has changed. */
  async function readContent() {
    const position = previousPosition ??
      await conversationPosition(state.options, state.conversationId, mode);
    if (!previousPosition && state.ready && state.mode === mode &&
        state.position === position.position &&
        state.generation === position.generation &&
        state.computerPosition === position.computerPosition &&
        state.dispatcherReady === position.dispatcherReady) {
      return;
    }
    const result = await chatRows(state.options, state.conversationId, mode, state.position,
      state.joinPosition);
    const stops = await visibleBudgetStops(state, result.rows);
    return { position, result, stops };
  }
}

/** Read the positions that show whether anything needs sending. */
async function conversationPosition(options: ChatOptions, conversationId: string, mode: Mode) {
  const dispatcherReady = mode === 'agent_session'
    ? await options.dispatcherReady?.() ?? true : true;
  const result = await options.db.query<{
    position: string | null; generation: string | null; computer_position: string | null;
  }>(
    `SELECT (SELECT max(position) FROM conversation_feed
        WHERE silo = $1 AND conversation_id = $2) AS position,
      (SELECT generation FROM projection_generations WHERE name = 'conversations') AS generation,
      (SELECT c.position FROM computers c JOIN conversation_feed f
        ON f.silo = c.silo AND f.data->>'assistantId' = c.assistant_id
        WHERE f.silo = $1 AND f.conversation_id = $2 AND f.type = 'conversation.created')
        AS computer_position`,
    [options.silo, conversationId]);
  return {
    position: Number(result.rows[0]?.position ?? 0),
    generation: Number(result.rows[0]?.generation ?? 0),
    computerPosition: mode === 'agent_session'
      ? Number(result.rows[0]?.computer_position ?? 0)
      : 0,
    dispatcherReady,
  };
}

/** Recognise a stop caused by a spending limit. */
function isBudgetStop(row: ChatRow) {
  return row.type === 'agent.turn_stop_requested' && row.data.reason === 'budget';
}

/** Hide a spending stop if the member cannot see the original request. */
async function visibleBudgetStops(state: Subscription, rows: ChatRow[]) {
  const stops = rows.filter(isBudgetStop);
  const turns: string[] = [];
  for (const stop of stops) {
    if (stop.data.turnId) turns.push(stop.data.turnId);
  }
  const visible = new Set<string>();
  if (turns.length === 0) return visible;
  // Load original turn positions before checking access again. A later Stop must
  // not reveal a request from before this person's visible history.
  const result = await state.options.db.query<{
    event_id: string; position: string; author_kind: string;
  }>(
    `SELECT event_id, position, data->>'authorKind' AS author_kind
      FROM conversation_feed WHERE silo = $1 AND conversation_id = $2
      AND type = 'message.posted' AND event_id = ANY($3::text[])`,
    [state.options.silo, state.conversationId, turns]);
  for (const row of result.rows) {
    if (row.author_kind === 'human' && Number(row.position) >= (state.joinPosition ?? 0)) {
      visible.add(row.event_id);
    }
  }
  return visible;
}

/** Send the rows in order and ask the client to reload after a rebuild. */
function sendRows(state: Subscription, result: Awaited<ReturnType<typeof chatRows>>,
  visibleStops: Set<string>) {
  if ((state.position > 0 && state.generation !== result.generation) ||
      state.position > result.position) {
    state.generation = result.generation;
    state.position = 0;
    send(state, 'resync');
    state.socket.close(1013);
    return;
  }
  state.generation = result.generation;
  for (const row of result.rows) {
    if (state.socket.bufferedAmount > 64 * 1024) {
      send(state, 'resync');
      state.socket.close(1013);
      return;
    }
    state.position = row.position;
    sendRow(state, row, visibleStops);
  }
  if (result.rows.length === 100) return;
  // All rows through this boundary were scanned, including hidden late reports.
  state.position = result.position;
  if (!state.ready || state.computerState !== result.computerState ||
      state.computerRecovered !== result.computerRecovered ||
      state.computerLostAt !== result.computerLostAt ||
      state.dispatcherReady !== result.dispatcherReady) {
    state.computerState = result.computerState;
    state.computerRecovered = result.computerRecovered;
    state.computerLostAt = result.computerLostAt;
    state.dispatcherReady = result.dispatcherReady;
    const extra = { computerState: state.computerState, computerRecovered: state.computerRecovered,
      computerLostAt: state.computerLostAt, dispatcherReady: state.dispatcherReady };
    send(state, 'ready', extra);
    state.ready = true;
  }
}

/** Leave out a spending stop the member may not see. */
function sendRow(state: Subscription, row: ChatRow, visibleStops: Set<string>) {
  const budgetStop = isBudgetStop(row);
  const turnId = row.data.turnId;
  if (budgetStop && (!turnId || !visibleStops.has(turnId))) return;
  const extra = { row };
  send(state, 'event', extra);
  if (budgetStop) {
    const notification = { turnId };
    send(state, 'budget_stop', notification);
  }
}

/** Check each message against the shared contract before sending it. */
function send(state: Subscription, type: string, extra = {}) {
  if (state.socket.readyState !== state.socket.OPEN) return;
  const message = {
    version: 1, topic: 'conversation', conversationId: state.conversationId,
    type, position: state.position, generation: state.generation, ...extra,
  };
  const checked = chatMessageSchema.parse(message);
  state.socket.send(JSON.stringify(checked));
}

/** Tell the client that access was refused and close the socket. */
function refuse(state: Subscription) {
  send(state, 'refused');
  state.socket.close(1008);
}
