/** @file Keep each private gateway route on its own socket and drain it before releasing the lease. */
import { once } from 'node:events';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';

import { createLogger } from '@opencrane/observability';

const loopback = '127.0.0.1';

/** Bind only after the writer takes its lease. Drain accepted work before releasing it. */
export async function startPrivateHttp(
  port: number,
  receive: (request: IncomingMessage, response: ServerResponse) => Promise<void>,
)
{
  const logger = createLogger('gateway-private-http');
  const active = new Map<IncomingMessage, Promise<void>>();

  /** Follow each operation to completion even if the dispatcher disconnects. */
  function handle(request: IncomingMessage, response: ServerResponse): void
  {
    /** Keep failed private work out of the process rejection queue and the public reply. */
    async function respond(): Promise<void>
    {
      try
      {
        await receive(request, response);
      }
      catch (cause)
      {
        // A thrown message can include keys, prompts or the signed request body.
        const errorName = cause instanceof Error ? cause.name : Error.name;
        const details = { errorName };
        logger.error(details, 'Private gateway request failed');
        if (response.destroyed || response.writableEnded)
          return;
        if (response.headersSent)
        {
          response.destroy();
          return;
        }
        response.writeHead(503);
        response.end();
      }
    }

    /** Release the request after the operation finishes or the owner refuses it. */
    function finished(): void
    {
      active.delete(request);
    }

    const work = respond();
    active.set(request, work);
    void work.then(finished);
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
