/** @file Keep nightly Memory requests on the dispatcher's private Agent Gateway port. */
import { once } from 'node:events';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';

import { preparationReceiver } from '@opencrane/memory-preparation/receiver';
import type { PrepareNight } from '@opencrane/memory-preparation/types';

const loopback = '127.0.0.1';

/** Bind only after the writer takes its lease. Drain accepted work before releasing it. */
export async function startMaintenance(prepare: PrepareNight, port: number)
{
  const receive = preparationReceiver(prepare);
  const active = new Map<IncomingMessage, Promise<void>>();

  /** Follow each operation to completion even if the dispatcher disconnects. */
  function handle(request: IncomingMessage, response: ServerResponse): void
  {
    const work = receive(request, response);
    active.set(request, work);

    /** Release the request after Memory has recorded the result or refused it. */
    function finished(): void
    {
      active.delete(request);
    }

    void work.finally(finished);
  }

  const server = createServer(handle);
  server.listen(port, loopback);
  await once(server, 'listening');
  const address = server.address();
  if (!address || typeof address === 'string')
  {
    await server[Symbol.asyncDispose]();
    throw new Error('Memory preparation listener has no address');
  }

  /** Discard unfinished uploads and wait for any writes already in progress. */
  async function drain(): Promise<void>
  {
    const stopped = server[Symbol.asyncDispose]();
    for (const request of active.keys())
    {
      if (!request.complete)
        request.destroy();
    }
    await stopped;
    await Promise.all(active.values());
  }

  let shutdown: Promise<void> | undefined;

  /** Let simultaneous shutdown callers wait for the same drain. */
  function close(): Promise<void>
  {
    shutdown ??= drain();
    return shutdown;
  }

  return { url: `http://${loopback}:${address.port}`, close };
}
