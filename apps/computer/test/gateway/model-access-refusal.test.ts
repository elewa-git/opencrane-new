import { once } from 'node:events';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { expect, it, vi } from 'vitest';
import { proxy } from '../../src/gateway/proxy.ts';
import { proxyControl } from '../../src/gateway/proxy-control.ts';

interface RefusalCase {
  label: string;
  status: number;
  marker?: string;
  body: string;
  expected?: string;
  parseFailure?: boolean;
}
const refusalBody = JSON.stringify({ reason: 'model_access_refused' });
const cases: RefusalCase[] = [
  { label: 'confirmed model access refusal', status: 403, marker: 'refused',
    body: refusalBody, expected: 'model_access_refused' },
  { label: 'unmarked provider error', status: 403, body: refusalBody },
  { label: 'unavailable gateway', status: 503, marker: 'refused', body: refusalBody },
  { label: 'another refusal', status: 403, marker: 'refused',
    body: '{"reason":"membership_refused"}' },
  { label: 'unreadable refusal', status: 403, marker: 'refused', body: 'PRIVATE_REFUSAL_PAYLOAD is not JSON', parseFailure: true },
  { label: 'oversized refusal', status: 403, marker: 'refused',
    body: JSON.stringify({ reason: 'model_access_refused', extra: 'x'.repeat(5000) }) },
];

async function keepsTypedRefusal(testCase: RefusalCase) {
  const directory = mkdtempSync(`${tmpdir()}/model-refusal-`);
  const stderr = vi.spyOn(process.stderr, 'write');
  let requests = 0;
  function receive(incoming: IncomingMessage, response: ServerResponse) {
    requests++;
    incoming.resume();
    response.statusCode = testCase.status;
    if (testCase.marker) response.setHeader('x-opencrane-decision', testCase.marker);
    response.write(testCase.body.slice(0, 10));
    response.end(testCase.body.slice(10));
  }
  const gateway = createServer(receive);
  gateway.listen(0, '127.0.0.1');
  await once(gateway, 'listening');
  const address = gateway.address();
  if (!address || typeof address === 'string') throw new Error('Missing test listener');
  const options = { callerPath: `${directory}/caller`,
    controlSocket: `${directory}/control.sock`, port: 0 };
  const local = await proxy(`http://127.0.0.1:${address.port}`, options);
  try {
    const grant = { thread: 'thread', turnId: 'turn', conversation: 'chat',
      computer: 'computer', token: 'token', expires: Date.now() + 60_000 };
    await proxyControl('/grant', grant, options.controlSocket);
    const request = { method: 'POST', headers: {
      authorization: `Bearer ${local.caller}`, 'session-id': 'thread',
    }, body: JSON.stringify({ model: 'gpt-6-luna', input: 'Hello' }) };
    const response = await fetch(`${local.url}/v1/responses`, request);
    expect(response.status).toBe(testCase.status);
    expect(await response.text()).toBe(testCase.body);
    expect(local.modelRefusal('turn')).toBe(testCase.expected);
    expect(local.modelRefusal('another-turn')).toBeUndefined();
    expect(requests).toBe(1);
    if (testCase.parseFailure) {
      const diagnostic = {
        level: 'warn',
        operation: 'computer.model_refusal.parse',
        err: { name: 'SyntaxError' },
      };
      expect(stderr.mock.calls).toEqual([[`${JSON.stringify(diagnostic)}\n`]]);
      const recorded = JSON.stringify(stderr.mock.calls);
      expect(recorded).not.toContain(testCase.body);
      expect(recorded).not.toContain('PRIVATE_REFUSAL_PAYLOAD');
    } else {
      expect(stderr).not.toHaveBeenCalled();
    }
    await proxyControl('/drop', grant, options.controlSocket);
    expect(local.modelRefusal('turn')).toBeUndefined();
  } finally {
    stderr.mockRestore();
    await local.close();
    gateway.closeAllConnections();
    const closed = once(gateway, 'close');
    gateway.close();
    await closed;
    rmSync(directory, { recursive: true, force: true });
  }
}
it.each(cases)('keeps only a $label on its own live turn', keepsTypedRefusal);
