/** @file Reproduce a second worker taking a credential fixture’s port before the child binds. */

import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { it, onTestFinished, vi } from 'vitest';

import * as testing from '@opencrane/nats-network-fixture/ports';

import { credentialDemo } from './credential-demo.ts';

/** Leave another worker listening where a port probe would have directed the child. */
async function avoidsOccupiedPort()
{
  let unexpectedRequests = 0;

  /** Refuse probes and forwarded data intended for a different test account. */
  function refuse(_request: IncomingMessage, response: ServerResponse)
  {
    unexpectedRequests++;
    response.writeHead(503);
    response.end();
  }

  const occupied = createServer(refuse);
  occupied.listen(0, '127.0.0.1');
  await once(occupied, 'listening');
  const address = occupied.address();
  assert.ok(address && typeof address === 'object');
  const portProbe = vi.spyOn(testing, 'freePort');
  portProbe.mockResolvedValue(address.port);

  /** Release the occupied socket and restore other fixtures’ port selection. */
  async function release()
  {
    portProbe.mockRestore();
    await occupied[Symbol.asyncDispose]();
  }
  onTestFinished(release);

  const accounts = [
    { account: 'account-a', key: randomUUID(), permitted: true },
    { account: 'account-b', key: randomUUID(), permitted: false },
  ] as const;
  const forward = await credentialDemo(accounts);
  const proxy = createServer(forward);
  proxy.listen(0, '127.0.0.1');
  await once(proxy, 'listening');
  try {
    const target = proxy.address();
    assert.ok(target && typeof target === 'object');
    const version = '2026-07-28';
    const method = 'tools/list';
    const headers = {
      'content-type': 'application/json', 'mcp-method': method, 'mcp-protocol-version': version,
    };
    const params = { _meta: { 'io.modelcontextprotocol/protocolVersion': version } };
    const body = { jsonrpc: '2.0', id: 'ready', method, params };
    const options = { method: 'POST', headers, body: JSON.stringify(body) };
    const reply = await fetch(`http://127.0.0.1:${target.port}/`, options);
    assert.equal(reply.status, 200);
    assert.match(await reply.text(), /"who_am_i"/u);
    assert.equal(unexpectedRequests, 0);
  } finally {
    await proxy[Symbol.asyncDispose]();
  }
}
it('starts the credential provider when another worker takes the probed port', avoidsOccupiedPort);

/** Report a bad account file before any HTTP probe or retry can occur. */
async function refusesInvalidAccounts()
{
  const accounts = [
    { account: 'account-a', key: '', permitted: true },
    { account: 'account-b', key: randomUUID(), permitted: false },
  ] as const;
  await assert.rejects(credentialDemo(accounts), /stopped before listening/u);
}
it('rejects an early child exit without exposing the account file', refusesInvalidAccounts);
