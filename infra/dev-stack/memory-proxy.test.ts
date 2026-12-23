import assert from 'node:assert/strict';
import { createServer, request, type IncomingMessage, type ServerResponse } from 'node:http';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { test } from 'node:test';
import { startMemoryProxy } from './memory-proxy.ts';

async function call(socketPath: string, path: string, method = 'POST') {
  const completed = Promise.withResolvers<{ status: number; body: string }>();
  function receive(response: IncomingMessage) {
    const chunks: Buffer[] = [];
    function collect(chunk: Buffer) { chunks.push(chunk); }
    function end() {
      completed.resolve({ status: response.statusCode!, body: Buffer.concat(chunks).toString() });
    }
    response.on('data', collect);
    response.on('end', end);
    response.on('error', completed.reject);
  }
  const options = { socketPath, path, method, headers: { 'x-memory-context': 'test-pass' } };
  const outgoing = request(options, receive);
  outgoing.on('error', completed.reject);
  outgoing.end('original request bytes');
  return completed.promise;
}

async function forwardsOnlyMemoryRequests() {
  let received = 0;
  function receive(incoming: IncomingMessage, response: ServerResponse) {
    received += 1;
    assert.equal(incoming.headers['x-memory-context'], 'test-pass');
    response.writeHead(200);
    incoming.pipe(response);
  }
  const backend = createServer(receive);
  backend.listen(0, '127.0.0.1');
  await once(backend, 'listening');
  const address = backend.address();
  assert(address && typeof address !== 'string');
  const directory = await mkdtemp(`${tmpdir()}/memory-proxy-`);
  const socketPath = `${directory}/memory.sock`;
  const proxy = await startMemoryProxy(socketPath, address.port);
  try {
    for (const path of ['/mcp/memory/server', '/mcp/memory/server/prepare']) {
      assert.deepEqual(await call(socketPath, path),
        { status: 200, body: 'original request bytes' });
    }
    assert.equal((await call(socketPath, '/api/memory/scopes')).status, 404);
    assert.equal((await call(socketPath, '/mcp/memory/server', 'GET')).status, 404);
    assert.equal(received, 2);
  } finally {
    proxy.closeAllConnections();
    backend.closeAllConnections();
    proxy.close();
    backend.close();
    await rm(directory, { recursive: true, force: true });
  }
}

test('the private socket forwards only Memory calls and keeps their signed bytes',
  forwardsOnlyMemoryRequests);
