import { record as asRecord } from './record.ts';
import { afterEach, assert, describe, expect, it, vi } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { WebSocket } from 'ws';
import { encodeSession } from '@opencrane/auth';
import { buildServer } from '../src/server.ts';
import { attachWebSocketServer, WEBSOCKET_PATH } from '../src/websocket.ts';
import {
  helloEchoSchema,
  errorMessageSchema,
  eventValidationResultSchema,
} from '@opencrane/protocol-connection-checks';
import { testAuthConfig } from './support/test-auth-config.ts';

// Configure the session's organisation so these tests exercise WebSocket messages.
const authConfig = testAuthConfig({ expectedOrgId: 'org-1' });
const nowSeconds = Math.floor(Date.now() / 1000);
const sessionCookie = encodeSession(authConfig, { sub: 'user-1', orgId: 'org-1', roles: ['member'], authTime: nowSeconds, exp: nowSeconds + 3600 });
// testAuthConfig's redirectUri is https://app.example.test/auth/callback.
const wsHeaders = { Origin: 'https://app.example.test', Cookie: `${authConfig.cookieName}=${sessionCookie}` };

// These examples are independent of the production message names.
const wire = {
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
    const expected = { status: 'ok' };
    assert.deepEqual(response.json(), expected);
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

describe('server logging', () => {
  let app: FastifyInstance | undefined;

  afterEach(async () => {
    await app?.close();
    app = undefined;
    vi.unstubAllEnvs();
  });

  /** Build a server that logs to memory at info level (vitest.config.ts turns logging off by default). */
  function loggingServer(): { app: FastifyInstance; text: () => string; lines: () => Record<string, unknown>[] } {
    vi.stubEnv('LOG_LEVEL', 'info');
    const chunks: string[] = [];
    app = buildServer(authConfig, { logDestination: { write: (msg: string) => void chunks.push(msg) } });
    const text = (): string => chunks.join('');
    return { app, text, lines: () => text().split('\n').filter(Boolean).map((line) => asRecord(JSON.parse(line))) };
  }

  it('redacts a token in the url of a request to a route that exists, and names the request id request_id', async () => {
    const logs = loggingServer();

    await logs.app.inject({ method: 'GET', url: '/healthz?token=SECRET_INJECT&keep=1' });

    expect(logs.text()).not.toContain('SECRET_INJECT');
    const incoming = logs.lines().find((line) => line['msg'] === 'incoming request');
    expect(asRecord(incoming?.['req'])['url']).toBe('/healthz');
    expect(incoming?.['request_id']).toBe('req-1');
    expect(incoming?.['reqId']).toBeUndefined();
  });

  it("redacts the token in Fastify's own 'Route ... not found' line for a route that does not exist (found logged verbatim)", async () => {
    const logs = loggingServer();

    const response = await logs.app.inject({ method: 'GET', url: '/nope?token=SECRET_B404&code=SECRET_CODE' });

    expect(response.statusCode).toBe(404);
    expect(logs.text()).not.toMatch(/SECRET_/u);
    expect(logs.lines().some((line) => line['msg'] === 'Route GET:/nope not found')).toBe(true);
  });

  it('redacts a secret carried on an error a route throws', async () => {
    const logs = loggingServer();
    logs.app.get('/boom', () => {
      throw Object.assign(new Error('upstream failed'), { apiKey: 'SECRET_ROUTE_KEY', config: { headers: { authorization: 'Bearer SECRET_ROUTE_AUTH' } } });
    });

    const response = await logs.app.inject({ method: 'GET', url: '/boom?access_token=SECRET_ROUTE_URL' });

    expect(response.statusCode).toBe(500);
    expect(logs.text()).toContain('upstream failed');
    expect(logs.text()).not.toMatch(/SECRET_/u);
  });
});
