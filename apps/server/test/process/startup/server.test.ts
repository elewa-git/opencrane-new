/** @file Check Server readiness, socket replies and the contents of application logs. */
import { afterEach, assert, describe, it, vi } from 'vitest';
import { z } from 'zod';
import type { FastifyInstance } from 'fastify';
import { WebSocket } from 'ws';
import { encodeSession } from '@opencrane/auth/session';
import { buildServer } from '../../../src/server.ts';
import { attachWebSocketServer, WEBSOCKET_PATH } from '../../../src/realtime/websocket.ts';
import {
  helloEchoSchema,
  errorMessageSchema,
  eventValidationResultSchema,
} from '@opencrane/protocol-connection-checks';
import { testAuthConfig } from '@opencrane/auth/testing/fixtures';

// Configure the session's organisation so these tests exercise WebSocket messages.
const authConfig = testAuthConfig({ expectedOrgId: 'org-1' });
const nowSeconds = Math.floor(Date.now() / 1000);
const sessionCookie = encodeSession(authConfig, { sub: 'user-1', orgId: 'org-1', roles: ['member'], authTime: nowSeconds, exp: nowSeconds + 3600 });
// testAuthConfig's redirectUri is https://app.example.test/auth/callback.
const wsHeaders = { Origin: 'https://app.example.test', Cookie: `${authConfig.cookieName}=${sessionCookie}` };

// These examples are independent of the production message names.
const wire = {
  healthy: 'ok',
  greeting: 'hello',
  check: 'validateEvent',
  result: 'eventValidationResult',
  joined: 'member.joined',
  member: 'member',
  invalid: 'no.such.event',
} as const;

/** Send the original bytes, including malformed JSON, over a real authenticated socket. */
async function exchange(raw: string): Promise<string>
{
  const app = buildServer(authConfig);
  try {
    const options = { port: 0, host: '127.0.0.1' };
    await app.listen(options);
    attachWebSocketServer(app.server, app.log, authConfig);
    const address = app.server.address();
    if (address === null || typeof address === 'string')
      throw new Error('expected a network address');

    const url = 'ws://127.0.0.1:' + address.port + WEBSOCKET_PATH;
    const headers = { headers: wsHeaders };
    const socket = new WebSocket(url, headers);
    const response = Promise.withResolvers<Buffer>();
    function sendOriginalFrame()
    {
      socket.send(raw);
    }
    socket.once('open', sendOriginalFrame);
    socket.once('message', response.resolve);
    socket.once('error', response.reject);
    try {
      const data = await response.promise;
      return data.toString('utf8');
    } finally {
      socket.close();
    }
  } finally {
    await app.close();
  }
}

async function health()
{
  const app = buildServer(authConfig);
  try {
    const request = { method: 'GET', url: '/healthz' } as const;
    const response = await app.inject(request);
    assert.strictEqual(response.statusCode, 200);
    const expected = { status: wire.healthy };
    const healthReply = z.strictObject({ status: z.string() });
    const reply = healthReply.parse(response.json());
    assert.deepEqual(reply, expected);
  } finally {
    await app.close();
  }
}

async function echoGreeting()
{
  const greeting = { type: wire.greeting, text: 'hello, opencrane' };
  const data = await exchange(JSON.stringify(greeting));
  const echo = helloEchoSchema.parse(JSON.parse(data));
  assert.strictEqual(echo.type, wire.greeting);
  assert.strictEqual(echo.text, greeting.text);
  const timestamp = new Date(echo.echoedAt);
  assert.doesNotThrow(timestamp.toISOString.bind(timestamp));
}

async function validateJoined()
{
  const data = { memberId: 'mem_1', email: 'alice@example.com', displayName: 'Alice', role: wire.member };
  const event = {
    id: 'evt_1',
    type: wire.joined,
    source: 'opencrane-server',
    time: '2026-09-30T10:00:00.000Z',
    subject: 'member-alice',
    silo: 'acme',
    data,
  };
  const request = { type: wire.check, event };
  const response = await exchange(JSON.stringify(request));
  const reply = eventValidationResultSchema.parse(JSON.parse(response));
  assert.strictEqual(reply.type, wire.result);
  assert.isTrue(reply.valid);
}

async function validateUnregistered()
{
  const event = {
    id: 'evt_1', type: wire.invalid, source: 's', time: '2026-09-30T10:00:00.000Z',
    subject: 's', silo: 'acme', data: {},
  };
  const request = { type: wire.check, event };
  const response = await exchange(JSON.stringify(request));
  const reply = eventValidationResultSchema.parse(JSON.parse(response));
  assert.isFalse(reply.valid);
  assert.strictEqual(reply.reason, 'unknown_event_type');
}

function serverCases()
{
  const unrecognised = 'expected a hello or validateEvent message';
  const refusals = [
    { label: 'a message that is not a hello', raw: '{"type":"not-hello"}', expected: unrecognised },
    { label: 'a message that is not valid JSON', raw: '{not json', expected: 'invalid JSON' },
    { label: 'a valid JSON number outside the finite range', raw: '1e309', expected: unrecognised },
    {
      label: 'a greeting with an extra property named __proto__',
      raw: '{"type":"hello","text":"hi","__proto__":{"name":"extra"}}',
      expected: unrecognised,
    },
  ];

  async function checkRefusal(example: typeof refusals[number])
  {
    const data = await exchange(example.raw);
    const reply = errorMessageSchema.parse(JSON.parse(data));
    assert.strictEqual(reply.type, 'error');
    assert.strictEqual(reply.message, example.expected);
  }

  it('GET /healthz returns ok', health);
  it('echoes a typed hello over the WebSocket endpoint', echoGreeting);
  it.each(refusals)('replies with a typed error for $label', checkRefusal);
  it('validates an event through @opencrane/events and accepts a well-formed one', validateJoined);
  it('validates an event through @opencrane/events and rejects an unknown event type',
    validateUnregistered);
}

describe('server skeleton', serverCases);

const incomingRequest = 'incoming request';
const missingRoute = 'Route GET:/nope not found';
const logText = z.string();
const optionalText = logText.optional();
const loggedRequest = z.object({ url: optionalText });
const logEntry = z.object({
  msg: optionalText,
  req: loggedRequest.optional(),
  request_id: optionalText,
  reqId: optionalText,
});

/** Reject unreadable log lines rather than dropping them from a privacy check. */
function readLog(line: string)
{
  return logEntry.parse(JSON.parse(line));
}

function loggingCases()
{
  let app: FastifyInstance | undefined;

  async function closeLoggingServer()
  {
    await app?.close();
    app = undefined;
    vi.unstubAllEnvs();
  }

  afterEach(closeLoggingServer);

  /** Capture the complete log so the assertions also see fields outside the parsed request. */
  function loggingServer()
  {
    vi.stubEnv('LOG_LEVEL', 'info');
    const chunks: string[] = [];

    function write(message: string): void
    {
      chunks.push(message);
    }

    function text(): string
    {
      return chunks.join('');
    }

    function messages()
    {
      const captured = text();
      const lines = captured.split('\n');
      const entries = lines.filter(Boolean);
      return entries.map(readLog);
    }

    const options = { logDestination: { write } };
    app = buildServer(authConfig, options);
    return { app, text, messages };
  }

  async function redactsRequest()
  {
    const logs = loggingServer();
    const request = { method: 'GET', url: '/healthz?token=SECRET_INJECT&keep=1' } as const;
    await logs.app.inject(request);
    assert.notInclude(logs.text(), 'SECRET_INJECT');
    const messages = logs.messages();
    function isIncoming(line: z.output<typeof logEntry>): boolean
    {
      return line.msg === incomingRequest;
    }
    const incoming = messages.find(isIncoming);
    assert.strictEqual(incoming?.req?.url, '/healthz');
    assert.strictEqual(incoming?.request_id, 'req-1');
    assert.isUndefined(incoming?.reqId);
  }

  async function redactsMissingRoute()
  {
    const logs = loggingServer();
    const request = { method: 'GET', url: '/nope?token=SECRET_B404&code=SECRET_CODE' } as const;
    const response = await logs.app.inject(request);
    assert.strictEqual(response.statusCode, 404);
    assert.notMatch(logs.text(), /SECRET_/u);
    const messages = logs.messages();
    function isMissingRoute(line: z.output<typeof logEntry>): boolean
    {
      return line.msg === missingRoute;
    }
    assert.isTrue(messages.some(isMissingRoute));
  }

  async function redactsThrownError()
  {
    const logs = loggingServer();
    function throwFailure(): never
    {
      const headers = { authorization: 'Bearer SECRET_ROUTE_AUTH' };
      const details = { apiKey: 'SECRET_ROUTE_KEY', config: { headers } };
      throw Object.assign(new Error('upstream failed'), details);
    }
    logs.app.get('/boom', throwFailure);
    const request = { method: 'GET', url: '/boom?access_token=SECRET_ROUTE_URL' } as const;
    const response = await logs.app.inject(request);
    assert.strictEqual(response.statusCode, 500);
    assert.include(logs.text(), 'upstream failed');
    assert.notMatch(logs.text(), /SECRET_/u);
  }

  it('redacts tokens in known URLs and names the request identifier request_id', redactsRequest);
  it('redacts tokens in the Fastify route not found message', redactsMissingRoute);
  it('redacts a secret carried on an error a route throws', redactsThrownError);
}

describe('server logging', loggingCases);
