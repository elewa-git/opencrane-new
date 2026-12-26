/** @file Attach the authenticated WebSocket endpoint to the Server HTTP listener. */

import type { IncomingMessage, Server as HttpServer } from 'node:http';
import { URL } from 'node:url';
import { WebSocketServer, type WebSocket } from 'ws';
import type { FastifyBaseLogger } from 'fastify';
import { parseEventByType } from '@opencrane/events/parse';
import { isOrganisationSession, type AuthConfig } from '@opencrane/auth/config';
import { readSessionCookie, type SessionCookie } from '@opencrane/auth/session';
import { chatSubscribeSchema } from '@opencrane/protocol/chat';
import { chatContextSubscribeSchema } from '@opencrane/protocol/chat-context';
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
import type { RealtimeOptions } from './realtime.types.ts';

/** Accept socket requests at this path and leave desktop viewing on its own route. */
export const WEBSOCKET_PATH = '/ws';

const rateWindowMs = 1_000;
const messagesPerWindow = 20;
const maximumQueuedBytes = 64 * 1024;
const retryLater = 1013;
const subscriptionConflict = 1008;
const internalError = 1011;

/** Decode a single buffer or a fragmented frame with the same UTF-8 rules. */
function toUtf8(raw: Buffer | ArrayBuffer | Buffer[]): string {
  if (Array.isArray(raw)) {
    return Buffer.concat(raw).toString('utf8');
  }
  if (Buffer.isBuffer(raw)) {
    return raw.toString('utf8');
  }
  return Buffer.from(raw).toString('utf8');
}

/** Close a stale connection if its previous ping went unanswered. */
function heartbeat(socket: WebSocket, intervalMs: number) {
  let alive = true;
  /** Keep the connection open after the client answers. */
  function markAlive() {
    alive = true;
  }
  /** Send the next ping only while the client still responds. */
  function checkAlive() {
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
  function stopHeartbeat() {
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
      socket.close(retryLater, 'rate limit');
      return false;
    }
    if (socket.bufferedAmount > maximumQueuedBytes) {
      socket.close(retryLater, 'slow consumer');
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

/** Register the HTTP upgrade and connection handlers for authenticated clients. */
export function attachWebSocketServer(
  httpServer: HttpServer,
  logger: FastifyBaseLogger,
  authConfig: AuthConfig,
  realtime?: RealtimeOptions,
  sessionNow: () => Date = () => new Date(),
  heartbeatIntervalMs = 15_000,
): WebSocketServer {
  if (!Number.isSafeInteger(heartbeatIntervalMs) || heartbeatIntervalMs < 1 ||
      heartbeatIntervalMs > 2_147_483_647) {
    throw new Error('WebSocket heartbeat interval must be a positive timer-safe integer');
  }
  // Check the Origin as well as the session cookie. SameSite=Lax blocks other
  // sites, but a sibling subdomain is still the same site and could use the
  // cookie to open a socket. This deployment has one front-end origin, taken
  // from the OIDC redirect URI. Browsers send Origin during the handshake, so
  // refuse requests that omit it too.
  const allowedOrigin = new URL(authConfig.redirectUri).origin;
  const sessions = new WeakMap<IncomingMessage, SessionCookie>();
  const wss = new WebSocketServer({
    noServer: true,
    maxPayload: 16 * 1024,
    /** Require the configured origin and an active organisation session. */
    verifyClient: (info, callback) => {
      if (info.req.headers.origin !== allowedOrigin) {
        callback(false, 403, 'Forbidden');
        return;
      }
      try {
        const selected = readSessionCookie(authConfig, info.req.headers.cookie, sessionNow());
        if (!selected) {
          callback(false, 401, 'Unauthorized');
          return;
        }
        if (!isOrganisationSession(authConfig, selected.session)) {
          callback(false, 403, 'Forbidden');
          return;
        }
        sessions.set(info.req, selected);
        callback(true);
      } catch {
        callback(false, 401, 'Unauthorized');
      }
    },
  });

  // Separate upgrade owners must not reject each other's paths.
  httpServer.on('upgrade', (request, socket, head) => {
    if (request.url?.split('?')[0] !== WEBSOCKET_PATH) {
      if (!liveViewPath.test(request.url ?? '') || httpServer.listenerCount('upgrade') === 1) socket.end('HTTP/1.1 404 Not Found\r\nConnection: close\r\n\r\n');
      return;
    }
    wss.handleUpgrade(request, socket, head, client => wss.emit('connection', client, request));
  });

  /** Attach subscriptions only after the session passes its second expiry check. */
  const connect = (socket: WebSocket, request: IncomingMessage) => {
    const selected = sessions.get(request);
    sessions.delete(request);
    if (!selected || selected.session.exp * 1000 <= sessionNow().getTime()) {
      logger.warn({ operation: 'websocket.connect' }, 'websocket session unavailable');
      socket.close(1008, 'session unavailable');
      return;
    }
    const { session, cookie } = selected;
    trackSessionSocket(httpServer, cookie, socket);
    const subscribe = memberSubscription(socket, session, authConfig, logger, realtime);
    const chat = conversationSubscription(socket, session, authConfig, realtime?.chat);
    const context = contextSubscription(socket, session, authConfig, logger, realtime?.chat);
    let subscribed = false;
    heartbeat(socket, heartbeatIntervalMs);
    const acceptsFrame = frameLimit(socket);
    /** End only this socket when its conversation subscription fails. */
    function closeChat(): void
    {
      socket.close(internalError);
    }

    /** Let the client distinguish a failed members feed from a failed chat. */
    function closeMembers(): void
    {
      socket.close(internalError, 'members unavailable');
    }

    /** Keep each socket bound to at most one live feed. */
    function claimSubscription(): boolean
    {
      if (subscribed) {
        socket.close(subscriptionConflict);
        return false;
      }
      subscribed = true;
      return true;
    }

    /** Apply the socket limits before decoding a request or starting its subscription. */
    function receive(raw: Buffer | ArrayBuffer | Buffer[]): void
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
  };

  wss.on('connection', (socket: WebSocket, request) => {
    socket.on('error', () => {
      logger.error({ operation: 'websocket.connection' }, 'websocket connection error');
      socket.terminate();
    });
    try {
      connect(socket, request);
    } catch {
      logger.error({ operation: 'websocket.connect' }, 'websocket connection failed');
      socket.close(1011, 'connection failed');
    }
  });

  return wss;
}
