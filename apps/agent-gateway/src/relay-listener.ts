/** @file Manage private relay ports and recover their receipts under the budget lease. */

import { once } from 'node:events';
import { createServer, type Socket } from 'node:net';

import type { EventStore } from '@opencrane/event-store/jetstream';
import { startEgress } from '@opencrane/isolation-network-relay/recovery';
import type { RelayListener } from '@opencrane/isolation-network-relay/types';

const loopback = '127.0.0.1';
const chooseFreePort = 0;
const cancellation = 'abort';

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

/** Recover saved receipts before serving permits and close the relay ports on cancellation. */
export async function startRelays(store: EventStore, silo: string, directory: string,
  refused: () => void, signal: AbortSignal)
{
  const host = { createListener: createRelayListener };
  const runtime = await startEgress(store, silo, directory, refused, host);
  if (signal.aborted)
    runtime.interrupt();
  else
    signal.addEventListener(cancellation, runtime.interrupt, { once: true });

  /** Detach from cancellation before the lease owner waits for the final receipts. */
  function stopWatching()
  {
    signal.removeEventListener(cancellation, runtime.interrupt);
  }

  return { registry: runtime.registry, stopWatching, close: runtime.close };
}
