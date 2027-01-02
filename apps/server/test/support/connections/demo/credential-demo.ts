/** @file Run the local credential provider and forward a test account request to it. */

import { spawn, type ChildProcess, type Serializable, type SpawnOptions } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { request, type IncomingMessage, type ServerResponse } from 'node:http';
import { onTestFinished } from 'vitest';
import { z } from 'zod';

import type { CredentialDemoAccounts } from './credential-demo.types.ts';

const firstUnprivilegedPort = 1_024;
const lastPort = 65_535;
const integer = z.int();
const unprivileged = integer.min(firstUnprivilegedPort);
const listener = z.strictObject({ port: unprivileged.max(lastPort) });

/** Accept the port only from this child and reject startup if it exits before listening. */
function observeProvider(child: ChildProcess)
{
  const listening = Promise.withResolvers<number>();
  const closed = Promise.withResolvers<void>();

  /** Reject malformed messages before the parent can connect to an unintended service. */
  function ready(message: Serializable)
  {
    const receipt = listener.safeParse(message);
    if (receipt.success)
      listening.resolve(receipt.data.port);
    else
      listening.reject(new Error('Invalid demo tool listener address'));
  }

  /** Release shutdown even when the operating system could not start the child. */
  function stopped()
  {
    listening.reject(new Error('Demo tool process stopped before listening'));
    closed.resolve();
  }

  child.once('message', ready);
  child.once('error', listening.reject);
  child.once('close', stopped);
  return { port: listening.promise, closed: closed.promise };
}

/** Run the demo service in a child process to keep the test between applications. */
export async function credentialDemo(accounts: CredentialDemoAccounts)
{
  const directory = await mkdtemp(`${tmpdir()}/personal-key-demo-`);
  const file = `${directory}/accounts.json`;
  const fileOptions = { mode: 0o600 };
  await writeFile(file, JSON.stringify(accounts), fileOptions);
  const env = { PATH: process.env['PATH'], PORT: '0', DEMO_ACCOUNTS_FILE: file };
  const args = ['--experimental-strip-types', 'tests/fixtures/demo-mcp/src/main.ts'];
  const processOptions: SpawnOptions = {
    env, stdio: ['ignore', 'ignore', 'ignore', 'ipc'],
  };
  const child = spawn(process.execPath, args, processOptions);
  const provider = observeProvider(child);

  /** Stop the provider before removing its private account file. */
  async function close()
  {
    if (child.exitCode === null && child.signalCode === null) {
      child.kill('SIGTERM');
    }
    await provider.closed;
    const removeOptions = { recursive: true, force: true };
    await rm(directory, removeOptions);
  }
  onTestFinished(close);

  const port = await provider.port;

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
