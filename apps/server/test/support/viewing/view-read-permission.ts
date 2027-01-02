/** @file Pause selected OpenFGA replies while a viewing test changes a member’s access. */

import { once } from 'node:events';
import { createServer, request, type IncomingMessage, type ServerResponse } from 'node:http';
import { buffer as readBuffer } from 'node:stream/consumers';
import { z } from 'zod';

const check = z.object({ tuple_key: z.object({ object: z.string(), relation: z.string() }) });
const loopback = '127.0.0.1';
const defaultReplyCount = 2;

/** Relay a failed request as a gateway error so the test cannot mistake it for permission. */
function gatewayFailure(outgoing: ServerResponse)
{
  outgoing.writeHead(502);
  outgoing.end();
}

/** Hold successful replies for one object and relation until the caller releases or closes them. */
export async function holdOpenFgaReply(
  apiUrl: string,
  object: string,
  relation: string,
  replies = defaultReplyCount,
)
{
  const observed = Promise.withResolvers<void>();
  const released = Promise.withResolvers<void>();
  let held = 0;

  /** Leave unrelated access checks and all other API requests unaffected. */
  function selected(incoming: IncomingMessage, body: Buffer)
  {
    if (!incoming.url?.endsWith('/check'))
      return false;
    const query = check.safeParse(JSON.parse(body.toString()));
    if (!query.success)
      return false;
    const tuple = query.data.tuple_key;
    return tuple.object === object && tuple.relation === relation;
  }

  /** Preserve the body, headers and response of each request through the local proxy. */
  async function forward(incoming: IncomingMessage, outgoing: ServerResponse)
  {
    const body = await readBuffer(incoming);
    const hold = selected(incoming, body);

    /** Wake the test once the requested number of successful replies are waiting. */
    async function relay(response: IncomingMessage)
    {
      if (hold && response.statusCode === 200) {
        held++;
        if (held === replies)
          observed.resolve();
        await released.promise;
      }
      outgoing.writeHead(response.statusCode ?? 502, response.headers);
      response.pipe(outgoing);
    }

    /** Leave the proxy free to handle another request while a reply is held. */
    function respond(response: IncomingMessage)
    {
      void relay(response);
    }

    /** End the response if the local OpenFGA process is unavailable. */
    function failed()
    {
      gatewayFailure(outgoing);
    }

    const options = { method: incoming.method, headers: incoming.headers };
    const upstream = request(apiUrl + incoming.url, options, respond);
    upstream.on('error', failed);
    upstream.end(body);
  }

  /** Pass a failed request back to the waiting test with its original cause. */
  async function forwardOrFail(incoming: IncomingMessage, outgoing: ServerResponse)
  {
    try {
      await forward(incoming, outgoing);
    } catch (cause) {
      observed.reject(cause);
      gatewayFailure(outgoing);
    }
  }

  /** Let Node accept the next request while this reply is held. */
  function handle(incoming: IncomingMessage, outgoing: ServerResponse)
  {
    void forwardOrFail(incoming, outgoing);
  }

  const proxy = createServer(handle);
  proxy.listen(0, loopback);
  await once(proxy, 'listening');
  const address = proxy.address();
  if (!address || typeof address === 'string')
    throw new Error('Missing OpenFGA proxy port');

  /** Listen before closing so an immediate shutdown cannot leave the caller waiting. */
  async function waitForClose(): Promise<void>
  {
    await once(proxy, 'close');
  }

  /** Release every outstanding reply before waiting for the proxy to stop. */
  async function close()
  {
    released.resolve();
    const closed = waitForClose();
    proxy.close();
    proxy.closeAllConnections();
    await closed;
  }

  const proxyUrl = 'http://' + loopback + ':' + address.port;
  return { apiUrl: proxyUrl, observed: observed.promise, release: released.resolve, close };
}
