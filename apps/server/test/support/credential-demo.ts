/** @file Run the local credential provider and forward a test account request to it. */

import { spawn, type ChildProcess } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { once } from 'node:events';
import { request, type IncomingMessage, type ServerResponse } from 'node:http';
import { onTestFinished } from 'vitest';

import { freePort } from '@opencrane/event-store/testing';
import { until } from '@opencrane/authz/testing';

import type { CredentialDemoAccounts } from './credential-demo.types.ts';

/** Observe process termination before attempting to signal the child. */
async function waitForExit(child: ChildProcess): Promise<void>
{
  await once(child, 'exit');
}

/** Run the demo service in a child process to keep the test between applications. */
export async function credentialDemo(accounts: CredentialDemoAccounts)
{
  const directory = await mkdtemp(`${tmpdir()}/personal-key-demo-`);
  const file = `${directory}/accounts.json`;
  const fileOptions = { mode: 0o600 };
  await writeFile(file, JSON.stringify(accounts), fileOptions);
  const port = await freePort();
  const env = { PATH: process.env['PATH'], PORT: String(port), DEMO_ACCOUNTS_FILE: file };
  const args = ['--experimental-strip-types', 'tests/fixtures/demo-mcp/src/main.ts'];
  const processOptions = { env, stdio: 'ignore' as const };
  const child = spawn(process.execPath, args, processOptions);
  const exited = waitForExit(child);

  /** Stop the provider before removing its private account file. */
  async function close()
  {
    if (child.exitCode === null && child.signalCode === null) {
      child.kill('SIGTERM');
      await exited;
    }
    const removeOptions = { recursive: true, force: true };
    await rm(directory, removeOptions);
  }
  onTestFinished(close);

  /** Check the public tool list before handing requests to the child. */
  async function ready()
  {
    if (child.exitCode !== null) {
      throw new Error('Demo tool process stopped');
    }
    const body = { jsonrpc: '2.0', id: 'ready', method: 'tools/list',
      params: { _meta: { 'io.modelcontextprotocol/protocolVersion': '2026-07-28' } } };
    const requestOptions = { method: 'POST',
      headers: { 'content-type': 'application/json', 'mcp-method': 'tools/list',
        'mcp-protocol-version': '2026-07-28' }, body: JSON.stringify(body) };
    try {
      const reply = await fetch(`http://127.0.0.1:${port}/`, requestOptions);
      return reply.ok;
    } catch {
      return false;
    }
  }
  await until(ready);

  /** Preserve the caller’s method, headers and payload on the loopback request. */
  function forward(incoming: IncomingMessage, response: ServerResponse)
  {
    /** Pass the provider response back to the remote test service. */
    function received(upstream: IncomingMessage)
    {
      response.writeHead(upstream.statusCode ?? 502, upstream.headers);
      upstream.pipe(response);
    }
    const requestOptions = { host: '127.0.0.1', port, path: '/',
      method: incoming.method, headers: incoming.headers };
    const outgoing = request(requestOptions, received);

    /** Release both sides when either connection fails. */
    function failed()
    {
      outgoing.destroy();
      response.destroy();
    }
    outgoing.on('error', failed);
    incoming.on('error', failed);
    incoming.pipe(outgoing);
  }
  return forward;
}
