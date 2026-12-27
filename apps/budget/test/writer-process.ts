/** @file Run isolated Budget processes and interrupt only their private lease connections. */

import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { join } from 'node:path';

import { onTestFinished } from 'vitest';

import { freePort } from '@opencrane/nats-network-fixture/ports';
import { tcpProxy } from '@opencrane/nats-broker-fixture';

const entry = join(import.meta.dirname, '../src/command-main.ts');
const ready = 'Budget command listener ready';
const terminate = 'SIGTERM';
const kill = 'SIGKILL';

/** Give each writer its own connection to the temporary database and a unique loopback port. */
export async function commandProcess(settings: NodeJS.ProcessEnv, database: string)
{
  const address = new URL(database);
  const target = { host: address.hostname, port: Number(address.port) };

  /** Leave the test database's own connections untouched during a leader failure. */
  function databaseTarget()
  {
    return target;
  }
  const proxy = await tcpProxy(databaseTarget);
  const closeProxy = proxy.close.bind(proxy);
  onTestFinished(closeProxy);
  address.hostname = '127.0.0.1';
  address.port = String(proxy.port);
  const port = await freePort();
  const env = { ...settings, DATABASE_URL: address.href, BUDGET_COMMAND_PORT: String(port) };
  const options = { env };
  const child = spawn(process.execPath, ['--experimental-strip-types', entry], options);
  const exited = Promise.withResolvers<number | null>();
  let output = '';

  /** Observe readiness and check that diagnostic messages keep credentials private. */
  function capture(bytes: Buffer)
  {
    output += bytes.toString();
  }

  /** Resolve only when the process has finished closing its logs. */
  function finish(status: number | null)
  {
    exited.resolve(status);
  }

  child.stdout.on('data', capture);
  child.stderr.on('data', capture);
  child.on('close', finish);
  child.on('error', exited.reject);

  /** Stop a surviving child before returning the temporary database and NATS ports. */
  async function clean()
  {
    if (child.exitCode === null && child.signalCode === null)
      child.kill(kill);
    await exited.promise;
  }
  onTestFinished(clean);

  /** Fail early if a test process exits while waiting for a lease. */
  function listening()
  {
    if (child.exitCode !== null || child.signalCode !== null)
      throw new Error(output);
    return output.includes(ready);
  }

  /** Termination must work both for a waiting process and for an active listener. */
  async function stop()
  {
    child.kill(terminate);
    assert.equal(await exited.promise, 0, output);
  }

  /** A lost session or failed configuration must stop the process without logging key data. */
  async function failed(wasReady: boolean)
  {
    assert.equal(await exited.promise, 1, output);
    assert.equal(output.includes(ready), wasReady, output);
    assert.equal(output.includes('PRIVATE KEY'), false);
    assert.equal(output.includes(address.href), false);
  }

  return { port, listening, stop, failed, disconnect: proxy.dropConnections };
}
