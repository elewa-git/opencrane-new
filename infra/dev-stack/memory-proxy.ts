import { createServer, request, type IncomingMessage, type ServerResponse } from 'node:http';
import { once } from 'node:events';
import { createLogger } from '@opencrane/observability';

// Keep the host server on loopback while its models container uses a private socket.
export async function startMemoryProxy(socketPath: string, port: number) {
  const logger = createLogger('dev-memory-proxy');
  function forward(incoming: IncomingMessage, response: ServerResponse) {
    const allowed = incoming.url === '/mcp/memory/server'
      || incoming.url === '/mcp/memory/server/prepare';
    if (incoming.method !== 'POST' || !allowed) {
      incoming.resume();
      response.writeHead(404);
      response.end();
      return;
    }
    const options = { hostname: '127.0.0.1', port, path: incoming.url,
      method: incoming.method, headers: incoming.headers };
    function receive(upstream: IncomingMessage) {
      response.writeHead(upstream.statusCode ?? 503, upstream.headers);
      upstream.pipe(response);
    }
    const outgoing = request(options, receive);
    function failed(error: Error) {
      const diagnostic = { err: error };
      logger.error(diagnostic, 'Memory proxy request failed');
      outgoing.destroy();
      if (!response.headersSent) {
        response.writeHead(503);
      }
      response.end();
    }
    outgoing.on('error', failed);
    incoming.on('error', failed);
    incoming.pipe(outgoing);
  }
  const server = createServer(forward);
  server.listen(socketPath);
  await once(server, 'listening');
  return server;
}
