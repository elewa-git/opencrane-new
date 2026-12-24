import { randomUUID } from 'node:crypto';
import { afterEach, expect, it } from 'vitest';
import { createDemoServer } from '../src/server.ts';
import { discoverInventory } from '../../server/test/inventory.ts';

const accounts = [
  { account: 'Account A', key: randomUUID(), permitted: true },
  { account: 'Account B', key: randomUUID(), permitted: false },
] as const;
const server = createDemoServer(undefined, { accounts });
const version = '2026-07-28';
let revision = '';

async function request(method: string, name?: string, args?: Record<string, string>, key?: string,
  target = server) {
  const headers: Record<string, string> = {
    'mcp-protocol-version': version, 'mcp-method': method,
    'mcp-name': name ?? '', 'x-opencrane-mcp-revision': revision,
  };
  if (key) headers['authorization'] = `Bearer ${key}`;
  const params = { _meta: { 'io.modelcontextprotocol/protocolVersion': version },
    name, arguments: args };
  const response = await target.inject({ method: 'POST', url: '/', headers,
    payload: { jsonrpc: '2.0', id: 'request', method, params } });
  return response.json<{
    result?: { isError: boolean; structuredContent: Record<string, unknown> };
    error?: { message: string };
  }>();
}
async function inventory(method: 'server/discover' | 'tools/list', target = server) {
  const response = await request(method, undefined, undefined, undefined, target);
  return JSON.stringify(response.result);
}
async function prepare(target = server) {
  function discover(method: 'server/discover' | 'tools/list') {
    return inventory(method, target);
  }
  const discovered = await discoverInventory(discover);
  expect(discovered.rejectedTools).toEqual([]);
  expect(discovered.tools).toHaveLength(3);
  expect(discovered.schemaDigest)
    .toBe('ba1b210f9a6f369a3d54849741f1f6a8e37642e40e3c56e9066198a756597d66');
  revision = discovered.schemaDigest;
}
async function close() {
  await server.close();
}
afterEach(close);

async function actWithOwnRights() {
  await prepare();
  for (const account of accounts) {
    const identity = await request('tools/call', 'who_am_i', {}, account.key);
    expect(identity.result).toMatchObject({ isError: false,
      structuredContent: { subject: account.account, actedAs: account.account } });
    for (const name of ['read_fixture_quote', 'change_delivery_slot']) {
      const args = name === 'read_fixture_quote' ? { quoteId: 'DEMO-001' }
        : { quoteId: 'DEMO-001', slot: 'afternoon' };
      const response = await request('tools/call', name, args, account.key);
      expect(response.result).toMatchObject({ isError: !account.permitted,
        structuredContent: { actedAs: account.account } });
      if (!account.permitted) {
        expect(response.result?.structuredContent['reason']).toBe('not_permitted');
      }
    }
  }
  const missing = await request('tools/call', 'who_am_i', {});
  expect(missing.error?.message).toBe('invalid_request');
  const unknown = await request('tools/call', 'who_am_i', {}, randomUUID());
  expect(unknown.error?.message).toBe('invalid_request');
  const override = await request('tools/call', 'read_fixture_quote', {
    quoteId: 'DEMO-001', account: 'Account A',
  }, accounts[1].key);
  expect(override.error?.message).toBe('invalid_request');
}
it('checks identity and applies only the rights of the supplied key', actWithOwnRights);

async function concurrentPermittedAccounts() {
  const permittedAccounts = [
    { ...accounts[0], permitted: true },
    { ...accounts[1], permitted: true },
  ] as const;
  const concurrent = createDemoServer(undefined, { accounts: permittedAccounts });
  try {
    await prepare(concurrent);
    const readArguments = { quoteId: 'DEMO-001' };
    function readAs(account: typeof permittedAccounts[number]) {
      return request('tools/call', 'read_fixture_quote', readArguments, account.key, concurrent);
    }
    const reads = permittedAccounts.map(readAs);
    const replies = await Promise.all(reads);
    expect(replies[0]).toMatchObject({ result: { isError: false,
      structuredContent: { actedAs: 'Account A', effectCount: 0 } } });
    expect(replies[1]).toMatchObject({ result: { isError: false,
      structuredContent: { actedAs: 'Account B', effectCount: 0 } } });
  } finally {
    await concurrent.close();
  }
}
it('lets two permitted accounts read concurrently with their own keys', concurrentPermittedAccounts);

function rejectAmbiguousAccount()
{
  function sharedName()
  {
    const second = { ...accounts[1], account: accounts[0].account };
    return createDemoServer(undefined, { accounts: [accounts[0], second] });
  }

  function sharedKey()
  {
    const second = { ...accounts[1], key: accounts[0].key };
    return createDemoServer(undefined, { accounts: [accounts[0], second] });
  }

  expect(sharedName).toThrow('invalid_accounts');
  expect(sharedKey).toThrow('invalid_accounts');
}
it('refuses ambiguous account names and keys before serving requests', rejectAmbiguousAccount);
