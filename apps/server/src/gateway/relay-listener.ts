/** @file Bind each permitted computer connection to a private port on this process. */

import { once } from 'node:events';
import { createServer, type Socket } from 'node:net';

import type { RelayListener } from '@opencrane/models/egress-types';

const loopback = '127.0.0.1';
const chooseFreePort = 0;

/** Let the registry keep the port reserved until the permit expires, even after a disconnect. */
export function createRelayListener(accept: (socket: Socket) => void): RelayListener
{
  const listener = createServer(accept);

  /** Give the gateway the local address only after the operating system accepts the bind. */
  async function open(): Promise<string>
  {
    listener.listen(chooseFreePort, loopback);
    await once(listener, 'listening');
    const address = listener.address();
    if (!address || typeof address === 'string')
      throw new Error('egress_listener_refused');

    listener.unref();
    return `${loopback}:${address.port}`;
  }

  /** Release the reserved port when the permit expires, startup fails or the service stops. */
  function close(): void
  {
    listener.close();
  }

  return { open, close };
}
