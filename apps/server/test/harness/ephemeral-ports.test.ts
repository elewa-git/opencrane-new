/** @file Check that test listeners avoid a busy port even when given an explicit port number. */

import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { once } from 'node:events';
import { createServer } from 'node:net';
import { promisify } from 'node:util';
import { it } from 'vitest';

const execute = promisify(execFile);

/** Keep the selected port busy while another process tries both listener signatures. */
async function redirectsOccupiedPort()
{
  const occupied = createServer();
  occupied.listen(0, '127.0.0.1');
  await once(occupied, 'listening');
  try {
    const address = occupied.address();
    if (!address || typeof address === 'string')
      throw new Error('No occupied port');
    const hook = new URL('../support/ephemeral-ports.ts', import.meta.url);
    const { stdout } = await execute(process.execPath, [
      '--experimental-strip-types', '--import', hook.href,
      '--input-type=module', '--eval', `
        import assert from 'node:assert/strict';
        import { createServer } from 'node:http';
        import { once } from 'node:events';
        const occupied = Number(process.argv[1]);
        for (const option of [occupied, { port: occupied, host: '127.0.0.1' }]) {
          const server = createServer();
          server.listen(option);
          await once(server, 'listening');
          const address = server.address();
          assert(address && typeof address !== 'string');
          assert(address.port > 0 && address.port !== occupied);
          const closed = once(server, 'close');
          server.close();
          await closed;
        }
        console.log('listeners bound');
      `, String(address.port),
    ]);
    assert.equal(stdout.trim(), 'listeners bound');
  } finally {
    const closed = Promise.withResolvers<void>();
    /** Preserve a listener error so a failed cleanup cannot pass the test. */
    function confirmClose(error?: Error)
    {
      if (error)
        closed.reject(error);
      else
        closed.resolve();
    }
    occupied.close(confirmClose);
    await closed.promise;
  }
}

it('binds a fresh listener even when the port picked by the CLI is already occupied',
  redirectsOccupiedPort);
