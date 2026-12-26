/** @file Exercise the browser socket with signed session cookies and real upgrade requests. */

import { once } from 'node:events';
import type { ClientRequest, IncomingMessage } from 'node:http';
import { connect } from 'node:net';
import type { FastifyInstance } from 'fastify';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { WebSocket } from 'ws';
import { z } from 'zod';

import { encodeSession } from '@opencrane/auth/session';
import type { AuthConfig } from '@opencrane/auth/config';
import {
  replaceInCiphertext, tamperCookie, testAuthConfig, truncateAuthTag,
} from '@opencrane/auth/testing/fixtures';

import { buildServer } from '../../src/server.ts';
import { attachWebSocketServer, WEBSOCKET_PATH } from '../../src/realtime/websocket.ts';

/** Keep wire examples independent so changing production constants still fails these cases. */
const SocketExample = {
  Open: 'open',
  Greeting: 'hello',
  RateLimited: 'rate limit',
  SessionLost: 'session unavailable',
  Healthy: 'ok',
} as const;
const healthSchema = z.strictObject({ status: z.string() });
const authConfig = testAuthConfig({ expectedOrgId: 'org-1' });
const nowSeconds = Math.floor(Date.now() / 1000);
// testAuthConfig's redirectUri is https://app.example.test/auth/callback,
// so this is the one Origin the socket upgrade accepts.
const ALLOWED_ORIGIN = 'https://app.example.test';
const validSession = {
  sub: 'user-1', orgId: 'org-1', roles: [], authTime: nowSeconds, exp: nowSeconds + 3600,
};

/** Sign a fresh example session with the listener's test key. */
function validSessionCookie()
{
  return encodeSession(authConfig, validSession);
}

/** Supply the ordinary browser origin with the specific cookie under test. */
function requestHeaders(cookie: string)
{
  return { Origin: ALLOWED_ORIGIN, Cookie: `${authConfig.cookieName}=${cookie}` };
}

/** Bind a new listener to a free local port. */
async function startServer(config: AuthConfig = authConfig): Promise<{ app: FastifyInstance; url: string }>
{
  const app = buildServer(config);
  await app.listen({ port: 0, host: '127.0.0.1' });
  attachWebSocketServer(app.server, app.log, config);
  const port = listeningPort(app);
  return { app, url: `ws://127.0.0.1:${port}${WEBSOCKET_PATH}` };
}

/** Use the port assigned by the operating system to this test server. */
function listeningPort(server: FastifyInstance)
{
  const address = server.server.address();
  if (!address || typeof address === 'string')
    throw new Error('expected a TCP address');
  return address.port;
}

/** Report the rejection status or a successful connection. */
function attemptUpgrade(url: string, headers: Record<string, string> = {}): Promise<number | typeof SocketExample.Open>
{
  const upgrade = Promise.withResolvers<number | typeof SocketExample.Open>();
  const socket = new WebSocket(url, { headers });

  /** Release an accepted connection as soon as the test has its result. */
  function accepted()
  {
    upgrade.resolve(SocketExample.Open);
    socket.close();
  }

  /** Keep a later socket error from masking the HTTP status of a rejected upgrade. */
  function rejected(_request: ClientRequest, response: IncomingMessage)
  {
    upgrade.resolve(response.statusCode ?? 0);
  }
  socket.on('open', accepted);
  socket.on('unexpected-response', rejected);
  socket.on('error', upgrade.reject);
  return upgrade.promise;
}

/** Send an invalid frame only after the initial HTTP handshake succeeds. */
function sendUnmaskedFrame(port: number, cookie: string): Promise<void>
{
  const result = Promise.withResolvers<void>();
  const socket = connect(port, '127.0.0.1');
  let upgraded = false;

  /** Bound the wait for the server to close the malformed connection. */
  function timedOut()
  {
    result.reject(new Error('socket did not close'));
  }

  const timeout = setTimeout(timedOut, 3000);

  /** Submit the same session and origin as an authenticated browser. */
  function requestUpgrade()
  {
    const headers = [
      'GET /ws HTTP/1.1',
      `Host: 127.0.0.1:${port}`,
      'Upgrade: websocket',
      'Connection: Upgrade',
      'Sec-WebSocket-Version: 13',
      'Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==',
      `Origin: ${ALLOWED_ORIGIN}`,
      `Cookie: ${authConfig.cookieName}=${cookie}`,
      '',
      '',
    ];
    socket.write(headers.join('\r\n'));
  }

  /** Reject a broken handshake independently of a correctly rejected frame. */
  function connected(chunk: Buffer)
  {
    if (upgraded)
      return;
    const response = chunk.toString('latin1');
    if (response.startsWith('HTTP/1.1 101')) {
      upgraded = true;
      const frame = Buffer.from([0x81, 0x02, 0x7b, 0x7d]);
      socket.write(frame);
    }
  }

  /** Resolve only if the server accepted the initial handshake. */
  function closed()
  {
    clearTimeout(timeout);
    if (upgraded)
      result.resolve();
    else
      result.reject(new Error('upgrade did not complete'));
  }

  socket.on('connect', requestUpgrade);
  socket.on('data', connected);
  socket.on('close', closed);
  socket.on('error', result.reject);
  return result.promise;
}

let app: FastifyInstance | undefined;

/** Release the test listener and restore the real clock before the next case. */
async function closeServer()
{
  vi.restoreAllMocks();
  await app?.close();
  app = undefined;
}

/** Test the entire origin string with a real cookie, including the scheme and port. */
async function rejectSimilarOrigin(origin: string)
{
  const started = await startServer();
  app = started.app;
  const cookie = `${authConfig.cookieName}=${validSessionCookie()}`;
  const headers = { Origin: origin, Cookie: cookie };
  const status = await attemptUpgrade(started.url, headers);
  const refusal = expect(status);
  refusal.toBe(403);
}

const similarOrigins = [
  'https://admin.example.test',
  'https://app.example.test:8443',
  'http://app.example.test',
  'https://app.example.test.example.org',
  'https://app.example.test/',
];
const originCase = it.each(similarOrigins);

/** A bad heartbeat setting must fail before the first upgrade handler is installed. */
function rejectHeartbeat(intervalMs: number)
{
  const server = buildServer(authConfig);
  app = server;
  const before = server.server.listenerCount('upgrade');

  /** Try the same startup path that installs the live browser listener. */
  function install()
  {
    const timing = { heartbeatIntervalMs: intervalMs };
    attachWebSocketServer(server.server, server.log, authConfig, undefined, timing);
  }

  const startup = expect(install);
  startup.toThrow('WebSocket heartbeat interval must be a positive timer-safe integer');
  const count = server.server.listenerCount('upgrade');
  const remaining = expect(count);
  remaining.toBe(before);
}

const rejectedTimers = [-1, 0, 0.5, 2_147_483_648, Number.NaN, Number.POSITIVE_INFINITY];
const timerCase = it.each(rejectedTimers);

/** Include the two legal timer limits without opening a connection or starting a timer. */
function allowHeartbeat(intervalMs: number)
{
  const server = buildServer(authConfig);
  app = server;
  const before = server.server.listenerCount('upgrade');
  const timing = { heartbeatIntervalMs: intervalMs };
  const sockets = attachWebSocketServer(server.server, server.log, authConfig, undefined, timing);
  try {
    const count = server.server.listenerCount('upgrade');
    const registered = expect(count);
    registered.toBe(before + 1);
  } finally {
    sockets.close();
  }
}

const boundaries = it.each([1, 2_147_483_647]);

/** Open a valid, signed-in WebSocket for the rate-limit cases. */
async function authenticatedSocket()
{
  const started = await startServer();
  app = started.app;
  const headers = requestHeaders(validSessionCookie());
  const socket = new WebSocket(started.url, { headers });
  await once(socket, 'open');
  return socket;
}

/** Deliver exactly twenty replies before closing the busy connection. */
async function closesExcessTrafficRetryably(): Promise<void>
{
  const socket = await authenticatedSocket();
  // Hold the window still while real frames travel through the authenticated connection.
  const fixedClock = vi.spyOn(Date, 'now');
  fixedClock.mockReturnValue(Date.now());
  const replies: string[] = [];
  function recordReply(data: Buffer): void
  {
    replies.push(data.toString());
  }
  function waitForClose(resolve: (close: { code: number; reason: string }) => void): void
  {
    function closed(code: number, reason: Buffer): void
    {
      resolve({ code, reason: reason.toString() });
    }
    socket.once('close', closed);
  }
  const closed = new Promise(waitForClose);
  socket.on('message', recordReply);
  try {
    for (let index = 1; index <= 20; index++) {
      socket.send(JSON.stringify({ type: SocketExample.Greeting, text: `allowed-${index}` }));
    }
    socket.send(JSON.stringify({ type: SocketExample.Greeting, text: 'excess message' }));
    const closedCheck = expect(await closed);
    closedCheck.toEqual({ code: 1013, reason: SocketExample.RateLimited });
    const countCheck = expect(replies);
    countCheck.toHaveLength(20);
    const firstCheck = expect(replies[0]);
    firstCheck.toContain('"text":"allowed-1"');
    const lastCheck = expect(replies[19]);
    lastCheck.toContain('"text":"allowed-20"');
    const excessCheck = expect(replies.join('\n'));
    excessCheck.not.toContain('excess message');
  } finally {
    socket.terminate();
  }
}

/** Wait for a reply before sending the next frame without depending on its contents. */
async function waitForMessage(socket: WebSocket): Promise<void>
{
  await once(socket, 'message');
}

/** Allow a new set of messages once the previous rate window has elapsed. */
async function acceptsFreshWindow(): Promise<void>
{
  const socket = await authenticatedSocket();
  const windowStart = Date.now();
  const clock = vi.spyOn(Date, 'now');
  clock.mockReturnValue(windowStart);
  try {
    for (const elapsed of [0, 1000]) {
      clock.mockReturnValue(windowStart + elapsed);
      for (let index = 1; index <= 20; index++) {
        const received = waitForMessage(socket);
        socket.send(JSON.stringify({ type: SocketExample.Greeting, text: 'within limit' }));
        await received;
      }
      const readyCheck = expect(socket.readyState);
      readyCheck.toBe(WebSocket.OPEN);
    }
  } finally {
    socket.terminate();
  }
}

/** Refuses an upgrade with no session cookie at all, with 401, before completing it. */
async function missingCookie()
{
  const started = await startServer();
  app = started.app;
  const result = await attemptUpgrade(started.url, { Origin: ALLOWED_ORIGIN });
  const unauthorised = expect(result);
  unauthorised.toBe(401);
}

/** Refuses an upgrade with a tampered session cookie. */
async function tamperedCookie()
{
  const started = await startServer();
  app = started.app;
  const headers = requestHeaders(tamperCookie(validSessionCookie()));
  const result = await attemptUpgrade(started.url, headers);
  const unauthorised = expect(result);
  unauthorised.toBe(401);
}

/** Refuses an upgrade with a session cookie whose authentication tag has been cut down to 4 bytes. */
async function shortTag()
{
  const started = await startServer();
  app = started.app;
  const headers = requestHeaders(truncateAuthTag(validSessionCookie(), 4));
  const result = await attemptUpgrade(started.url, headers);
  const unauthorised = expect(result);
  unauthorised.toBe(401);
}

/** Refuses an upgrade with a session cookie forged to say org-2 (valid JSON, so only the tag can catch it). */
async function forgedOrganisation()
{
  const started = await startServer();
  app = started.app;
  const payload = JSON.stringify(validSession);
  const forged = replaceInCiphertext(validSessionCookie(), payload, '"org-1"', '"org-2"');
  const headers = requestHeaders(forged);
  const result = await attemptUpgrade(started.url, headers);
  const unauthorised = expect(result);
  unauthorised.toBe(401);
}

/** Refuses an upgrade with an expired session cookie. */
async function expiredSession()
{
  const started = await startServer();
  app = started.app;
  const session = { ...validSession, authTime: nowSeconds - 7200, exp: nowSeconds - 1 };
  const expired = encodeSession(authConfig, session);
  const headers = requestHeaders(expired);
  const result = await attemptUpgrade(started.url, headers);
  const unauthorised = expect(result);
  unauthorised.toBe(401);
}

/** Accepts an upgrade with a valid session cookie and the expected Origin. */
async function validUpgrade()
{
  const started = await startServer();
  app = started.app;
  const headers = requestHeaders(validSessionCookie());
  const result = await attemptUpgrade(started.url, headers);
  const resultCheck = expect(result);
  resultCheck.toBe(SocketExample.Open);
}

/** Reject an otherwise valid user when the installation has no organisation. */
async function refusesWithoutOrganisation(): Promise<void>
{
  const config = testAuthConfig();
  const started = await startServer(config);
  app = started.app;
  const headers = {
    Origin: ALLOWED_ORIGIN,
    Cookie: `${config.cookieName}=${encodeSession(config, validSession)}`,
  };
  const result = await attemptUpgrade(started.url, headers);
  const refusal = expect(result);
  refusal.toBe(403);
}

/** Keeps the organisation pin while accepting only an exact identity exception. */
async function extraIdentity()
{
  const config = testAuthConfig({ expectedOrgId: 'org-1',
    extraIdentities: [{ issuer: 'https://idp.example.test', subject: 'owner' }] });
  const started = await startServer(config);
  app = started.app;
  function outsideOrganisation(sub: string)
  {
    const session = { ...validSession, sub, orgId: 'org-other' };
    const token = encodeSession(config, session);
    return { Origin: ALLOWED_ORIGIN, Cookie: `${config.cookieName}=${token}` };
  }
  const refusal = expect(await attemptUpgrade(started.url, outsideOrganisation('other')));
  refusal.toBe(403);
  const successCheck = expect(await attemptUpgrade(started.url, outsideOrganisation('owner')));
  successCheck.toBe(SocketExample.Open);
}

/** Closes a session that expires between authentication and connection while the server stays healthy. */
async function expiresOnConnection()
{
  const authenticatedAt = new Date('2026-10-01T12:00:00.000Z');
  const expiredAtConnection = new Date('2026-10-01T12:00:01.000Z');
  const session = { ...validSession, exp: expiredAtConnection.getTime() / 1000 };
  const times = [authenticatedAt, expiredAtConnection];
  const now = () => times.shift() ?? expiredAtConnection;
  app = buildServer(authConfig);
  await app.listen({ port: 0, host: '127.0.0.1' });
  const timing = { sessionNow: now };
  attachWebSocketServer(app.server, app.log, authConfig, undefined, timing);
  const port = listeningPort(app);
  const headers = requestHeaders(encodeSession(authConfig, session));
  const socket = new WebSocket(`ws://127.0.0.1:${port}${WEBSOCKET_PATH}`, { headers });

  const ended = Promise.withResolvers<{ code: number; reason: string }>();
  function onClose(code: number, reason: Buffer)
  {
    ended.resolve({ code, reason: reason.toString() });
  }
  socket.on('close', onClose);
  socket.on('error', ended.reject);
  const closed = await ended.promise;

  const closeCheck = expect(closed);
  closeCheck.toEqual({ code: 1008, reason: SocketExample.SessionLost });
  const clockCheck = expect(times);
  clockCheck.toEqual([]);
  const health = await fetch(`http://127.0.0.1:${port}/healthz`);
  const healthy = expect(health.status);
  healthy.toBe(200);
  const body = healthSchema.parse(await health.json());
  const bodyCheck = expect(body);
  bodyCheck.toEqual({ status: SocketExample.Healthy });
}

/** Return the raw HTTP reply for a path the standard WebSocket client would normalise. */
function upgradeTarget(port: number, target: string)
{
  const request = Promise.withResolvers<string>();
  const socket = connect(port, '127.0.0.1');
  let bytes = '';

  /** Stop an unanswered request before it can delay the next case. */
  function timedOut()
  {
    socket.destroy();
    request.reject(new Error('Upgrade did not close'));
  }

  /** Send the target verbatim to exercise the upgrade router. */
  function connected()
  {
    const headers = [
      `GET ${target} HTTP/1.1`, 'Host: localhost', 'Connection: Upgrade', 'Upgrade: websocket', '', '',
    ];
    socket.write(headers.join('\r\n'));
  }

  /** Keep the whole reply even when it spans multiple packets. */
  function received(chunk: Buffer)
  {
    bytes += chunk.toString();
  }

  /** Deliver the reply when the server has closed the connection. */
  function complete()
  {
    request.resolve(bytes);
  }

  socket.setTimeout(3000, timedOut);
  socket.on('connect', connected);
  socket.on('data', received);
  socket.on('error', request.reject);
  socket.on('end', complete);
  return request.promise;
}

/** Refuses malformed and unknown upgrade targets without crashing the server. */
async function wrongTargets()
{
  const started = await startServer();
  app = started.app;
  const port = listeningPort(started.app);
  for (const target of ['//[', '/unknown']) {
    const response = await upgradeTarget(port, target);
    const pathCheck = expect(response);
    pathCheck.toContain('404');
  }
  const headers = requestHeaders(validSessionCookie());
  const successCheck = expect(await attemptUpgrade(started.url, headers));
  successCheck.toBe(SocketExample.Open);
  const response = await fetch(`http://127.0.0.1:${port}/healthz`);
  const healthy = expect(response.status);
  healthy.toBe(200);
}

/** Contains an unmasked frame while rejecting a session that expired after authentication. */
async function expiredUnmaskedMessage()
{
  const authenticatedAt = new Date('2026-10-01T12:00:00.000Z');
  const expiredAtConnection = new Date('2026-10-01T12:00:01.000Z');
  const session = { ...validSession, exp: expiredAtConnection.getTime() / 1000 };
  const times = [authenticatedAt, expiredAtConnection];
  app = buildServer(authConfig);
  await app.listen({ port: 0, host: '127.0.0.1' });
  const now = () => times.shift() ?? expiredAtConnection;
  const timing = { sessionNow: now };
  attachWebSocketServer(app.server, app.log, authConfig, undefined, timing);
  const port = listeningPort(app);

  await sendUnmaskedFrame(port, encodeSession(authConfig, session));

  const clockCheck = expect(times);
  clockCheck.toEqual([]);
  const response = await fetch(`http://127.0.0.1:${port}/healthz`);
  const healthy = expect(response.status);
  healthy.toBe(200);
}

/** Contains an unmasked frame on an active connection. */
async function unmaskedMessage()
{
  const started = await startServer();
  app = started.app;
  const port = listeningPort(started.app);

  await sendUnmaskedFrame(port, validSessionCookie());

  const response = await fetch(`http://127.0.0.1:${port}/healthz`);
  const healthy = expect(response.status);
  healthy.toBe(200);
}

/** Refuses an upgrade with a valid session cookie but no Origin header. */
async function missingOrigin()
{
  const started = await startServer();
  app = started.app;
  const headers = { Cookie: `${authConfig.cookieName}=${validSessionCookie()}` };
  const result = await attemptUpgrade(started.url, headers);
  const refusal = expect(result);
  refusal.toBe(403);
}

/** Refuses an upgrade with a valid session cookie but a foreign Origin (cross-site WebSocket hijacking). */
async function foreignOrigin()
{
  const started = await startServer();
  app = started.app;
  const headers = { ...requestHeaders(validSessionCookie()), Origin: 'https://evil.example' };
  const result = await attemptUpgrade(started.url, headers);
  const refusal = expect(result);
  refusal.toBe(403);
}

/** Run the browser handshake checks against a fresh listener for each case. */
function checkUpgrades()
{
  afterEach(closeServer);
  originCase('refuses a signed-in browser with a different Origin of %s', rejectSimilarOrigin);
  timerCase('refuses an unsafe heartbeat interval of %s ms', rejectHeartbeat);
  boundaries('accepts a valid heartbeat interval of %s ms', allowHeartbeat);
  it('closes the 21st message retryably before handling it', closesExcessTrafficRetryably);
  it('accepts twenty messages and another twenty in a new window', acceptsFreshWindow);
  it('refuses an upgrade with no session cookie at all, with 401, before completing it',
    missingCookie);
  it('refuses an upgrade with a tampered session cookie',
    tamperedCookie);
  it('refuses an upgrade with a session cookie whose authentication tag has been cut down to 4 bytes',
    shortTag);
  it('refuses an upgrade with a session cookie forged to say org-2 (valid JSON, so only the tag can catch it)',
    forgedOrganisation);
  it('refuses an upgrade with an expired session cookie',
    expiredSession);
  it('accepts an upgrade with a valid session cookie and the expected Origin',
    validUpgrade);
  it('refuses a valid development session when no organisation is configured',
    refusesWithoutOrganisation);
  it('keeps the organisation pin while accepting only an exact identity exception',
    extraIdentity);
  it('closes a session that expires between authentication and connection while the server stays healthy',
    expiresOnConnection);
  it('refuses malformed and unknown upgrade targets without crashing the server',
    wrongTargets);
  it('contains an unmasked frame while rejecting a session that expired after authentication',
    expiredUnmaskedMessage);
  it('contains an unmasked frame on an active connection',
    unmaskedMessage);
  it('refuses an upgrade with a valid session cookie but no Origin header',
    missingOrigin);
  it('refuses an upgrade with a valid session cookie but a foreign Origin (cross-site WebSocket hijacking)',
    foreignOrigin);
}

describe('WebSocket upgrade requires a session', checkUpgrades);
