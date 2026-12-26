/** @file Keep each private gateway route on its own socket and drain it before releasing the lease. */
import { once } from 'node:events';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';

const loopback = '127.0.0.1';

/** Bind only after the writer takes its lease. Drain accepted work before releasing it. */
export async function startPrivateHttp(
  port: number,
  receive: (request: IncomingMessage, response: ServerResponse) => Promise<void>,
)
{
  const active = new Map<IncomingMessage, Promise<void>>();

  /** Follow each operation to completion even if the dispatcher disconnects. */
  function handle(request: IncomingMessage, response: ServerResponse): void
  {
    const work = receive(request, response);
    active.set(request, work);

    /** Release the request after the operation finishes or the owner refuses it. */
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
    throw new Error('Private gateway listener has no address');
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
