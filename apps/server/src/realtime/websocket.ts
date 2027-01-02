/** @file Attach the authenticated WebSocket endpoint to the Server HTTP listener. */

import type { IncomingMessage, Server as HttpServer } from 'node:http';
import type { Duplex } from 'node:stream';
import { URL } from 'node:url';
import type { FastifyBaseLogger } from 'fastify';
import { WebSocketServer, type VerifyClientCallbackAsync, type WebSocket } from 'ws';

import { parseEventByType } from '@opencrane/events/parse';
import { isOrganisationSession, type AuthConfig } from '@opencrane/auth/config';
import { readSessionCookie, type SessionCookie } from '@opencrane/auth-sessions';
import { chatSubscribeSchema } from '@opencrane/protocol-chat-feed';
import { chatContextSubscribeSchema } from '@opencrane/protocol-connection-socket/context';
import {
  SocketCheckType,
  errorMessageSchema,
  eventValidationResultSchema,
  helloMessageSchema,
  validateEventMessageSchema,
} from '@opencrane/protocol-connection-checks';
import type { HelloEcho } from '@opencrane/protocol-connection-checks/types';
import { messageJsonSchema } from '@opencrane/protocol-json';
import { subscribeSchema } from '@opencrane/protocol-people-updates';

import { liveViewPath } from '../computers/view.ts';
import { contextSubscription } from '../chat/live/context-live.ts';
import { conversationSubscription } from '../chat/live/realtime.ts';
import { trackSessionSocket } from '../auth/session-sockets.ts';
import { memberSubscription } from './realtime.ts';
import type { RealtimeOptions, SocketTiming } from './realtime.types.ts';
import {
  defaultHeartbeatIntervalMs, maximumQueuedBytes, membersUnavailable,
  millisecondsPerSecond, SocketClose,
} from './socket-limits.ts';

/** Accept socket requests at this path and leave desktop viewing on its own route. */
export const WEBSOCKET_PATH = '/ws';

const rateWindowMs = 1_000;
const messagesPerWindow = 20;
const maximumPayloadBytes = 16 * 1024;
const maximumTimerMs = 2_147_483_647;
// A request with no target belongs to neither upgrade handler.
const missingPath = '';
const SocketLog = {
  Connect: 'websocket.connect',
  Connection: 'websocket.connection',
} as const;
const unauthorised = 'Unauthorized';
const forbidden = 'Forbidden';

/** Decode a single buffer or a fragmented frame with the same UTF-8 rules. */
function toUtf8(raw: Buffer | ArrayBuffer | Buffer[]): string
{
  if (Array.isArray(raw)) {
    const complete = Buffer.concat(raw);
    return complete.toString('utf8');
  }
  if (Buffer.isBuffer(raw)) {
    return raw.toString('utf8');
  }
  const bytes = Buffer.from(raw);
  return bytes.toString('utf8');
}

/** Close a stale connection if its previous ping went unanswered. */
function heartbeat(socket: WebSocket, intervalMs: number)
{
  let alive = true;
  /** Keep the connection open after the client answers. */
  function markAlive()
  {
    alive = true;
  }
  /** Send the next ping only while the client still responds. */
  function checkAlive()
  {
    if (!alive || socket.readyState !== socket.OPEN) {
      socket.terminate();
      return;
    }
    alive = false;
    socket.ping();
  }
  socket.on('pong', markAlive);
  const timer = setInterval(checkAlive, intervalMs);
  timer.unref();
  /** Stop checking once the socket closes. */
  function stopHeartbeat()
  {
    clearInterval(timer);
  }
  socket.once('close', stopHeartbeat);
}

/** Keep the message count local to one connection and close a slow or busy socket. */
function frameLimit(socket: WebSocket): () => boolean
{
  let windowStart = Date.now();
  let messages = 0;

  /** Charge the current frame to this socket before reading any of its bytes. */
  function acceptsFrame(): boolean
  {
    if (socket.readyState !== socket.OPEN)
      return false;
    if (Date.now() - windowStart >= rateWindowMs) {
      windowStart = Date.now();
      messages = 0;
    }
    if (++messages > messagesPerWindow) {
      socket.close(SocketClose.RetryLater, 'rate limit');
      return false;
    }
    if (socket.bufferedAmount > maximumQueuedBytes) {
      socket.close(SocketClose.RetryLater, 'slow consumer');
      return false;
    }
    return true;
  }

  return acceptsFrame;
}

/** Report malformed input without returning its contents to the client. */
function sendInputError(socket: WebSocket, message: string): void
{
  const error = { type: SocketCheckType.Error, message };
  const reply = errorMessageSchema.parse(error);
  socket.send(JSON.stringify(reply));
}

/** Reply to a greeting or ask the registry to check a complete event without saving it. */
function checkMessage(socket: WebSocket, parsed: ReturnType<typeof messageJsonSchema.parse>): void
{
  const hello = helloMessageSchema.safeParse(parsed);
  if (hello.success) {
    const now = new Date();
    const echo: HelloEcho = {
      type: SocketCheckType.Greeting,
      text: hello.data.text,
      echoedAt: now.toISOString(),
    };
    socket.send(JSON.stringify(echo));
    return;
  }
  const request = validateEventMessageSchema.safeParse(parsed);
  if (!request.success) {
    sendInputError(socket, 'expected a hello or validateEvent message');
    return;
  }
  const outcome = parseEventByType(request.data.event);
  const type = SocketCheckType.ValidationResult;
  const result = outcome.success
    ? { type, valid: true }
    : { type, valid: false, reason: outcome.reason };
  const reply = eventValidationResultSchema.parse(result);
  socket.send(JSON.stringify(reply));
}

/** Read a fresh wall clock value at both session checks when no clock is supplied. */
function currentTime()
{
  return new Date();
}

/** Check the origin and cookie before the upgrade, then retain the session for that request. */
function sessionVerifier(
  authConfig: AuthConfig,
  sessionNow: () => Date,
  sessions: WeakMap<IncomingMessage, SessionCookie>,
): VerifyClientCallbackAsync
{
  // A sibling subdomain can receive the same cookie. Only the configured browser may use it.
  const redirect = new URL(authConfig.redirectUri);
  const allowedOrigin = redirect.origin;

  /** Refuse missing or different origins even if the client sends a valid session cookie. */
  const verify: VerifyClientCallbackAsync = (info, callback) =>
  {
    if (info.req.headers.origin !== allowedOrigin) {
      callback(false, 403, forbidden);
      return;
    }
    try {
      const selected = readSessionCookie(authConfig, info.req.headers.cookie, sessionNow());
      if (!selected) {
        callback(false, 401, unauthorised);
        return;
      }
      if (!isOrganisationSession(authConfig, selected.session)) {
        callback(false, 403, forbidden);
        return;
      }
      sessions.set(info.req, selected);
      callback(true);
    } catch {
      callback(false, 401, unauthorised);
    }
  };
  return verify;
}

/** Keep desktop viewing with its own listener and reject routes no listener recognises. */
function registerUpgrade(httpServer: HttpServer, sockets: WebSocketServer)
{
  /** Route an upgrade by its exact path, leaving any query string out of the comparison. */
  function upgrade(request: IncomingMessage, socket: Duplex, head: Buffer)
  {
    if (request.url?.split('?')[0] !== WEBSOCKET_PATH) {
      if (!liveViewPath.test(request.url ?? missingPath) || httpServer.listenerCount('upgrade') === 1)
        socket.end('HTTP/1.1 404 Not Found\r\nConnection: close\r\n\r\n');
      return;
    }

    /** Pass the original request along so the connection can check its verified session. */
    function accepted(client: WebSocket)
    {
      sockets.emit('connection', client, request);
    }

    sockets.handleUpgrade(request, socket, head, accepted);
  }

  httpServer.on('upgrade', upgrade);
}

/** Bind the frame limits and the three possible subscriptions to this browser connection. */
function listen(
  socket: WebSocket,
  subscribe: ReturnType<typeof memberSubscription>,
  chat: ReturnType<typeof conversationSubscription>,
  context: ReturnType<typeof contextSubscription>,
)
{
  let subscribed = false;
  const acceptsFrame = frameLimit(socket);

  /** End only this socket when its conversation subscription fails. */
  function closeChat()
  {
    socket.close(SocketClose.Failure);
  }

  /** Let the client distinguish a failed members feed from a failed chat. */
  function closeMembers()
  {
    socket.close(SocketClose.Failure, membersUnavailable);
  }

  /** Keep each socket bound to at most one live feed. */
  function claimSubscription()
  {
    if (subscribed) {
      socket.close(SocketClose.Refused);
      return false;
    }
    subscribed = true;
    return true;
  }

  /** Apply the socket limits before decoding a request or starting its subscription. */
  function receive(raw: Buffer | ArrayBuffer | Buffer[])
  {
    if (!acceptsFrame())
      return;
    let parsed: ReturnType<typeof messageJsonSchema.parse>;
    try {
      const text = toUtf8(raw);
      parsed = messageJsonSchema.parse(JSON.parse(text));
    } catch {
      sendInputError(socket, 'invalid JSON');
      return;
    }
    const personal = chatContextSubscribeSchema.safeParse(parsed);
    if (personal.success) {
      if (claimSubscription())
        context(personal.data.budget === true);
      return;
    }
    const conversation = chatSubscribeSchema.safeParse(parsed);
    if (conversation.success) {
      if (!claimSubscription())
        return;
      const { conversationId, since, generation } = conversation.data;
      const opening = chat(conversationId, since, generation);
      void opening.catch(closeChat);
      return;
    }
    const subscription = subscribeSchema.safeParse(parsed);
    if (subscription.success) {
      if (!claimSubscription())
        return;
      const { since, generation } = subscription.data;
      const opening = subscribe(since, generation);
      void opening.catch(closeMembers);
      return;
    }
    checkMessage(socket, parsed);
  }

  socket.on('message', receive);
}

/** Reject a session that expired between the handshake and the connection handler. */
function expired(selected: SessionCookie, sessionNow: () => Date)
{
  const expiryMs = selected.session.exp * millisecondsPerSecond;
  const now = sessionNow();
  return expiryMs <= now.getTime();
}

/** Register the HTTP upgrade and connection handlers for authenticated clients. */
export function attachWebSocketServer(
  httpServer: HttpServer,
  logger: FastifyBaseLogger,
  authConfig: AuthConfig,
  realtime?: RealtimeOptions,
  timing: SocketTiming = {},
): WebSocketServer
{
  const { sessionNow = currentTime, heartbeatIntervalMs = defaultHeartbeatIntervalMs } = timing;
  if (!Number.isSafeInteger(heartbeatIntervalMs) || heartbeatIntervalMs < 1 ||
      heartbeatIntervalMs > maximumTimerMs) {
    throw new Error('WebSocket heartbeat interval must be a positive timer-safe integer');
  }
  const sessions = new WeakMap<IncomingMessage, SessionCookie>();
  const verifyClient = sessionVerifier(authConfig, sessionNow, sessions);
  const settings = { noServer: true, maxPayload: maximumPayloadBytes, verifyClient };
  const sockets = new WebSocketServer(settings);
  registerUpgrade(httpServer, sockets);

  /** Attach subscriptions only after the session passes its second expiry check. */
  function connect(socket: WebSocket, request: IncomingMessage)
  {
    const selected = sessions.get(request);
    sessions.delete(request);
    if (!selected || expired(selected, sessionNow)) {
      const details = { operation: SocketLog.Connect };
      logger.warn(details, 'websocket session unavailable');
      socket.close(SocketClose.Refused, 'session unavailable');
      return;
    }
    const { session, cookie } = selected;
    trackSessionSocket(httpServer, cookie, socket);
    const subscribe = memberSubscription(socket, session, authConfig, logger, realtime);
    const chat = conversationSubscription(socket, session, authConfig, realtime?.chat);
    const context = contextSubscription(socket, session, authConfig, logger, realtime?.chat);
    heartbeat(socket, heartbeatIntervalMs);
    listen(socket, subscribe, chat, context);
  }

  /** Close only the affected connection if socket setup or a later network operation fails. */
  function connected(socket: WebSocket, request: IncomingMessage)
  {
    /** Prevent a connection error from terminating the HTTP server. */
    function terminate()
    {
      const details = { operation: SocketLog.Connection };
      logger.error(details, 'websocket connection error');
      socket.terminate();
    }
    socket.on('error', terminate);
    try {
      connect(socket, request);
    } catch {
      const details = { operation: SocketLog.Connect };
      logger.error(details, 'websocket connection failed');
      socket.close(SocketClose.Failure, 'connection failed');
    }
  }

  sockets.on('connection', connected);
  return sockets;
}
