import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { once } from 'node:events';
import { assert, expect, it } from 'vitest';
import { z } from 'zod';

const plainText = 'text/plain';
const refusalSchema = z.object({ error: z.string() });

async function returnsPlainGatewayRefusal()
{
  function receive(_request: IncomingMessage, response: ServerResponse)
  {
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
    const refused = expect(fetchThroughGateway(input));
    await refused.rejects.toThrow(
      'Authorisation refused by the organisation’s gateway');
  } finally {
    gateway.closeAllConnections();
    async function waitForClose()
    {
      await once(gateway, 'close');
    }
    const closed = waitForClose();
    gateway.close();
    await closed;
  }
}
it('returns a plain authorisation refusal without upstream details', returnsPlainGatewayRefusal);

async function fetchesAndChecksRedirects()
{
  const { webGateway } = await import('../support/web/web-gateway.ts');
  const gateway = await webGateway();
  try {
    const page = await gateway.run('https://example.com/page');
    const content = Buffer.from('Example website through the gateway.');
    const bytes = content.toString('base64');
    assert.deepEqual(page, { status: 200, contentType: plainText, bytes });
    const refused = await gateway.run('https://example.com/redirect');
    const refusal = refusalSchema.parse(refused);
    assert.include(refusal.error, 'Authorisation refused');
    assert.deepEqual(gateway.requests, ['/page', '/redirect']);
    for (const name of ['authorization', 'proxy-authorization', 'x-turn-token']) {
      assert.notInclude(gateway.headerNames, name);
    }
    assert.deepEqual(gateway.destinations, [
      '{"host":"example.com","port":443}', '{"host":"example.com","port":443}',
      '{"host":"blocked.example.org","port":443}',
    ]);
  } finally {
    await gateway.close();
  }
}
it('fetches HTTPS through CONNECT and rechecks a redirect destination', fetchesAndChecksRedirects);

async function followsApprovedRedirect()
{
  const { webGateway } = await import('../support/web/web-gateway.ts');
  const gateway = await webGateway();
  try {
    const result = await gateway.run('https://example.com/approved-redirect');
    const receipt = expect(result);
    receipt.toMatchObject({ status: 200 });
    assert.deepEqual(gateway.tunnels, ['example.com:443', 'example.com:443']);
    assert.deepEqual(gateway.requests, ['/approved-redirect', '/page']);
    const approved = '{"host":"example.com","port":443}';
    assert.deepEqual(gateway.destinations, [approved, approved]);
  } finally {
    await gateway.close();
  }
}
it('opens a fresh authorised HTTPS tunnel for each hop of an allowed redirect',
  followsApprovedRedirect);

async function abortsAnUnfinishedPage()
{
  const { webGateway } = await import('../support/web/web-gateway.ts');
  const gateway = await webGateway();
  try {
    const result = await gateway.run('https://example.com/slow', 500);
    const refusal = refusalSchema.parse(result);
    assert.match(refusal.error, /abort/iu);
    assert.deepEqual(gateway.requests, ['/slow']);
  } finally {
    await gateway.close();
  }
}
it('returns a failure when a page stops responding after its headers', abortsAnUnfinishedPage);

async function cancelsPendingHandshake()
{
  const { webGateway } = await import('../support/web/web-gateway.ts');
  const gateway = await webGateway();
  try {
    const reply = await gateway.run('https://silent.example.com/', 500);
    const refusal = refusalSchema.parse(reply);
    assert.match(refusal.error, /abort/iu);
    assert.deepEqual(gateway.destinations, ['{"host":"silent.example.com","port":443}']);
    assert.deepEqual(gateway.tunnels, ['silent.example.com:443']);
    assert.deepEqual(gateway.requests, []);
  } finally {
    await gateway.close();
  }
}
it('cancels a connection while waiting for the website certificate', cancelsPendingHandshake);
