/** @file Start a separate Admin process using only the disposable installation's settings. */
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';

import { assert, onTestFinished } from 'vitest';
import { z } from 'zod';

const entry = new URL('../src/main.ts', import.meta.url);
const command = ['--experimental-strip-types', fileURLToPath(entry)];
const integer = z.int();
const ready = z.object({ adminPort: integer.positive() });

/** Find the bound port in the service log and require a graceful exit on termination. */
export async function launchAdmin(env: NodeJS.ProcessEnv)
{
  const options = { env };
  const child = spawn(process.execPath, command, options);
  const exit = Promise.withResolvers<number | null>();
  child.once('exit', exit.resolve);
  child.once('error', exit.reject);

  /** Do not leave a failed fixture holding the database open. */
  async function clean()
  {
    if (child.exitCode === null && child.signalCode === null)
      child.kill();
    await exit.promise;
  }
  onTestFinished(clean);

  /** Wait for the operating system to release the service before starting its replacement. */
  async function stop()
  {
    child.kill();
    assert.equal(await exit.promise, 0);
  }

  const stream = { input: child.stdout };
  const lines = createInterface(stream);
  for await (const line of lines)
  {
    const result = ready.safeParse(JSON.parse(line));
    if (result.success)
      return { url: `http://127.0.0.1:${result.data.adminPort}`, stop };
  }
  throw new Error('Admin API exited before reporting its port');
}
