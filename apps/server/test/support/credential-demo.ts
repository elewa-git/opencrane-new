import { spawn } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { once } from 'node:events';
import { request, type IncomingMessage, type ServerResponse } from 'node:http';
import { freePort } from '@opencrane/event-store/testing';
import { until } from '@opencrane/authz/testing';
import { onTestFinished } from 'vitest';

export type CredentialDemoAccounts = readonly [
  { account: string; key: string; permitted: true },
  { account: string; key: string; permitted: false },
];

/** Run the demo service in a child process to keep the test between applications. */
export async function credentialDemo(accounts: CredentialDemoAccounts) {
  const directory = await mkdtemp(`${tmpdir()}/personal-key-demo-`);
  const file = `${directory}/accounts.json`;
  const fileOptions = { mode: 0o600 };
  await writeFile(file, JSON.stringify(accounts), fileOptions);
  const port = await freePort();
  const env = { PATH: process.env['PATH'], PORT: String(port), DEMO_ACCOUNTS_FILE: file };
  const args = ['--experimental-strip-types', 'tests/fixtures/demo-mcp/src/main.ts'];
  const processOptions = { env, stdio: 'ignore' as const };
  const child = spawn(process.execPath, args, processOptions);
  const exited = once(child, 'exit');
  async function close() {
    if (child.exitCode === null && child.signalCode === null) {
      child.kill('SIGTERM');
      await exited;
    }
    const removeOptions = { recursive: true, force: true };
    await rm(directory, removeOptions);
  }
  onTestFinished(close);
  async function ready() {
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
  function forward(incoming: IncomingMessage, response: ServerResponse) {
    function received(upstream: IncomingMessage) {
      response.writeHead(upstream.statusCode ?? 502, upstream.headers);
      upstream.pipe(response);
    }
    const requestOptions = { host: '127.0.0.1', port, path: '/',
      method: incoming.method, headers: incoming.headers };
    const outgoing = request(requestOptions, received);
    function failed() {
      outgoing.destroy();
      response.destroy();
    }
    outgoing.on('error', failed);
    incoming.on('error', failed);
    incoming.pipe(outgoing);
  }
  return forward;
}
