/** @file Check account identity and permissions with two distinct synthetic keys. */

import { randomUUID } from 'node:crypto';
import { expect, it } from 'vitest';

import { discoverInventory } from '@opencrane/tools-discovery/inventory';
import type { DemoCredentials } from '../src/demo.types.ts';
import { createDemoServer } from '../src/server.ts';
import { accountReply, inventoryReply } from './support/replies.ts';

const accounts = [
  { account: 'Account A', key: randomUUID(), permitted: true },
  { account: 'Account B', key: randomUUID(), permitted: false },
] as const;
const version = '2026-07-28';
const metadata = { 'io.modelcontextprotocol/protocolVersion': version };

async function prepare(credentials: DemoCredentials)
{
  const server = createDemoServer(undefined, credentials);
  try
  {
    const discovered = await discoverInventory(discover);
    expect(discovered.rejectedTools).toEqual([]);
    expect(discovered.tools).toHaveLength(3);
    expect(discovered.schemaDigest)
      .toBe('ba1b210f9a6f369a3d54849741f1f6a8e37642e40e3c56e9066198a756597d66');
    const revision = discovered.schemaDigest;
    return { server, call };

    async function call(name: string, args: Record<string, string>, key?: string)
    {
      const method = 'tools/call';
      const headers: Record<string, string> = {
        'mcp-protocol-version': version,
        'mcp-method': method,
        'mcp-name': name,
        'x-opencrane-mcp-revision': revision,
      };
      if (key)
        headers['authorization'] = `Bearer ${key}`;

      const params = { _meta: metadata, name, arguments: args };
      const payload = { jsonrpc: '2.0', id: 'request', method, params };
      const response = await server.inject({ method: 'POST', url: '/', headers, payload });
      for (const account of credentials.accounts)
        expect(response.body).not.toContain(account.key);
      return accountReply.parse(response.json());
    }
  }
  catch (cause)
  {
    await server.close();
    throw cause;
  }

  async function discover(method: 'server/discover' | 'tools/list')
  {
    const headers = { 'mcp-protocol-version': version, 'mcp-method': method, 'mcp-name': '' };
    const payload = { jsonrpc: '2.0', id: 'request', method, params: { _meta: metadata } };
    const response = await server.inject({ method: 'POST', url: '/', headers, payload });
    const parsed = inventoryReply.parse(response.json());
    return JSON.stringify(parsed.result);
  }
}

async function actWithOwnRights()
{
  const { server, call } = await prepare({ accounts });
  try
  {
    for (const account of accounts)
    {
      const identity = await call('who_am_i', {}, account.key);
      expect(identity).toMatchObject({
        result: {
          isError: false,
          structuredContent: { subject: account.account, actedAs: account.account },
        },
      });
      for (const name of ['read_fixture_quote', 'change_delivery_slot'])
      {
        const args: Record<string, string> = { quoteId: 'DEMO-001' };
        if (name === 'change_delivery_slot')
          args['slot'] = 'afternoon';

        const response = await call(name, args, account.key);
        expect(response).toMatchObject({
          result: { isError: !account.permitted, structuredContent: { actedAs: account.account } },
        });
        if (!account.permitted)
        {
          const structuredContent = { reason: 'not_permitted' };
          expect(response).toMatchObject({ result: { structuredContent } });
        }
      }
    }
    const missing = await call('who_am_i', {});
    expect(missing).toMatchObject({ error: { message: 'invalid_request' } });
    const unrecognised = await call('who_am_i', {}, randomUUID());
    expect(unrecognised).toMatchObject({ error: { message: 'invalid_request' } });
    const override = { quoteId: 'DEMO-001', account: 'Account A' };
    const refused = await call('read_fixture_quote', override, accounts[1].key);
    expect(refused).toMatchObject({ error: { message: 'invalid_request' } });

    const quote = await call('read_fixture_quote', { quoteId: 'DEMO-001' }, accounts[0].key);
    expect(quote).toMatchObject({ result: { structuredContent: { effectCount: 1 } } });
  }
  finally
  {
    await server.close();
  }
}
it('checks identity and applies only the rights of the supplied key', actWithOwnRights);

async function concurrentPermittedAccounts()
{
  const permittedAccounts = [
    { ...accounts[0], permitted: true },
    { ...accounts[1], permitted: true },
  ] as const;
  const { server, call } = await prepare({ accounts: permittedAccounts });
  try
  {
    const readArguments = { quoteId: 'DEMO-001' };
    function readAs(account: typeof permittedAccounts[number])
    {
      return call('read_fixture_quote', readArguments, account.key);
    }
    const reads = permittedAccounts.map(readAs);
    const replies = await Promise.all(reads);
    expect(replies[0]).toMatchObject({
      result: { isError: false, structuredContent: { actedAs: 'Account A', effectCount: 0 } },
    });
    expect(replies[1]).toMatchObject({
      result: { isError: false, structuredContent: { actedAs: 'Account B', effectCount: 0 } },
    });
  }
  finally
  {
    await server.close();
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
