import { EventEmitter } from 'node:events';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { Server, type RequestListener } from 'node:http';
import { tmpdir } from 'node:os';
import { send } from '@opencrane/models-requests-fixture/private-chat';
import { expect, it, vi } from 'vitest';
import { proxy } from '../../src/gateway/proxy.ts';

const forward = vi.hoisted(() => vi.fn());

vi.mock('node:http', async importOriginal => {
  const http = await importOriginal<typeof import('node:http')>();
  return { ...http, request: forward };
});

/** The proxy passes a listening callback for both of its servers. */
function isListeningCallback(value: unknown): value is () => void {
  return typeof value === 'function';
}

/** Keep the real control and model handlers while replacing both listening sockets. */
async function offlineProxy(directory: string) {
  const handlers: RequestListener[] = [];
  function listen(this: Server, ...args: unknown[]) {
    const ready = args.at(-1);
    if (!isListeningCallback(ready)) throw new Error('Expected a listening callback');
    vi.spyOn(this, 'address').mockReturnValue({ address: '127.0.0.1', family: 'IPv4', port: 1 });
    const receive: RequestListener = (request, response) => {
      this.emit('request', request, response);
    };
    const close = (done?: (error?: Error) => void) => {
      done?.();
      return this;
    };
    handlers.push(receive);
    vi.spyOn(this, 'close').mockImplementation(close);
    ready();
    return this;
  }
  vi.spyOn(Server.prototype, 'listen').mockImplementation(listen);
  const options = { callerPath: directory + '/caller', controlSocket: directory + '/socket', port: 0 };
  await writeFile(options.controlSocket, '');
  const runtime = await proxy('http://gateway.invalid', options, undefined, undefined, 'control');
  const [control, model] = handlers;
  if (!control || !model) throw new Error('Missing proxy handlers');
  return { runtime, control, model };
}

/** Lose the connection after accepting the request. The proxy must never try another payer. */
function interruptedRequest() {
  const outgoing = new EventEmitter();
  function end(raw: string) {
    outgoing.emit('error', new Error('Connection lost'));
    return raw;
  }
  return Object.assign(outgoing, { setTimeout: vi.fn(), end: vi.fn(end) });
}

it.each([
  { personal: true, path: '/personal/v1/responses' },
  { personal: undefined, path: '/v1/responses' },
])('uses the live grant alone to select $path and never retries', async ({ personal, path }) => {
  const directory = await mkdtemp(tmpdir() + '/personal-model-');
  const outgoing = interruptedRequest();
  forward.mockReset();
  forward.mockReturnValue(outgoing);
  try {
    const { runtime, control, model } = await offlineProxy(directory);
    const claims = JSON.stringify({ typ: 'turn', useChatGptPlan: personal });
    const token = 'fixture.' + Buffer.from(claims).toString('base64url') + '.fixture';
    const grant = { thread: 'thread', turnId: 'turn', token, computer: 'computer',
      expires: Date.now() + 60_000 };
    const bridge = { authorization: 'Bearer control' };
    expect((await send(control, '/grant', bridge, JSON.stringify(grant))).status).toBe(200);
    const headers = { authorization: 'Bearer ' + runtime.caller, 'session-id': 'thread',
      'x-turn-token': 'ignored', 'x-provider-key': 'ignored', 'x-opencrane-payer': 'chatgpt' };
    const payload = { model: 'gpt-6.1-sol', stream: true, input: 'Hello', max_output_tokens: 9000,
      client_metadata: { useChatGptPlan: 'true' } };
    const body = JSON.stringify(payload);
    expect((await send(model, '/personal/v1/responses', headers, body)).status).toBe(404);
    expect((await send(model, '/v1/responses', headers, body)).status).toBe(502);
    expect(forward).toHaveBeenCalledOnce();
    const expected = { method: 'POST', headers: { 'content-type': 'application/json',
      authorization: 'Bearer computer', 'x-turn-token': token, 'session-id': 'thread' } };
    const destination = 'http://gateway.invalid' + path;
    expect(forward).toHaveBeenCalledWith(destination, expected, expect.any(Function));
    const sent: unknown = JSON.parse(outgoing.end.mock.calls[0]![0]);
    expect(sent).toEqual({ ...payload, max_output_tokens: 2000 });
    await runtime.close();
  } finally {
    vi.restoreAllMocks();
    await rm(directory, { recursive: true, force: true });
  }
});
