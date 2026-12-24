import { z } from 'zod';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { once } from 'node:events';
import { expect, it } from 'vitest';

async function returnsPlainGatewayRefusal() {
  function receive(_request: IncomingMessage, response: ServerResponse) {
    response.writeHead(403);
    response.end('private upstream detail must not escape');
  }
  const gateway = createServer(receive);
  gateway.listen(0, '127.0.0.1');
  await once(gateway, 'listening');
  try {
    const address = gateway.address();
    if (!address || typeof address === 'string') {
      throw new Error('Missing gateway listener');
    }
    const { fetchThroughGateway } = await import('../../src/web/web-fetch.ts');
    const grant = { computer: 'computer-pass', token: 'turn-pass', turnId: 'turn',
      expires: Date.now() + 60_000 };
    const input = { url: 'https://example.com/', thread: 'thread', grant,
      gateway: `http://127.0.0.1:${address.port}`, signal: AbortSignal.timeout(5000) };
    await expect(fetchThroughGateway(input)).rejects.toThrow(
      'Authorisation refused by the organisation’s gateway');
  } finally {
    gateway.closeAllConnections();
    const closed = once(gateway, 'close');
    gateway.close();
    await closed;
  }
}
it('returns a plain authorisation refusal without upstream details', returnsPlainGatewayRefusal);

async function fetchesAndChecksRedirects() {
  const { webGateway } = await import('../support/web/web-gateway.ts');
  const gateway = await webGateway();
  try {
    const page = await gateway.run('https://example.com/page');
    const content = Buffer.from('Example website through the gateway.');
    const bytes = content.toString('base64');
    expect(page).toEqual({ status: 200, contentType: 'text/plain', bytes });
    const refused = await gateway.run('https://example.com/redirect');
    const refusal = z.object({ error: z.string() }).parse(refused);
    expect(refusal.error).toContain('Authorisation refused');
    expect(gateway.requests).toEqual(['/page', '/redirect']);
    for (const name of ['authorization', 'proxy-authorization', 'x-turn-token']) {
      expect(gateway.headerNames).not.toContain(name);
    }
    expect(gateway.destinations).toEqual([
      '{"host":"example.com","port":443}', '{"host":"example.com","port":443}',
      '{"host":"blocked.example.org","port":443}',
    ]);
  } finally {
    await gateway.close();
  }
}
it('fetches HTTPS through CONNECT and rechecks a redirect destination', fetchesAndChecksRedirects);

async function followsApprovedRedirect() {
  const { webGateway } = await import('../support/web/web-gateway.ts');
  const gateway = await webGateway();
  try {
    const result = await gateway.run('https://example.com/approved-redirect');
    expect(result).toMatchObject({ status: 200 });
    expect(gateway.tunnels).toEqual(['example.com:443', 'example.com:443']);
    expect(gateway.requests).toEqual(['/approved-redirect', '/page']);
    const approved = '{"host":"example.com","port":443}';
    expect(gateway.destinations).toEqual([approved, approved]);
  } finally {
    await gateway.close();
  }
}
it('opens a fresh authorised HTTPS tunnel for each hop of an allowed redirect',
  followsApprovedRedirect);

async function abortsAnUnfinishedPage() {
  const { webGateway } = await import('../support/web/web-gateway.ts');
  const gateway = await webGateway();
  try {
    const result = await gateway.run('https://example.com/slow', 500);
    const refusal = z.object({ error: z.string() }).parse(result);
    expect(refusal.error).toMatch(/abort/iu);
    expect(gateway.requests).toEqual(['/slow']);
  } finally {
    await gateway.close();
  }
}
it('returns a failure when a page stops responding after its headers', abortsAnUnfinishedPage);

async function cancelsPendingHandshake() {
  const { webGateway } = await import('../support/web/web-gateway.ts');
  const gateway = await webGateway();
  try {
    const reply = await gateway.run('https://silent.example.com/', 500);
    const refusal = z.object({ error: z.string() }).parse(reply);
    expect(refusal.error).toMatch(/abort/iu);
    expect(gateway.destinations).toEqual(['{"host":"silent.example.com","port":443}']);
    expect(gateway.tunnels).toEqual(['silent.example.com:443']);
    expect(gateway.requests).toEqual([]);
  } finally {
    await gateway.close();
  }
}
it('cancels a connection while waiting for the website certificate', cancelsPendingHandshake);
