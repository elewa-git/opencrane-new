/** @file Await the first Computer bridge connection without retaining a failure listener. */

import type { WebSocket, WebSocketServer } from 'ws';

/** Keep the failure listener only until the bridge accepts a peer, like Node's once helper. */
export function firstConnection(server: WebSocketServer): Promise<WebSocket>
{
  const peer = Promise.withResolvers<WebSocket>();

  function connected(socket: WebSocket)
  {
    server.off('error', failed);
    peer.resolve(socket);
  }

  function failed(error: Error)
  {
    server.off('connection', connected);
    peer.reject(error);
  }

  server.once('connection', connected);
  server.once('error', failed);
  return peer.promise;
}
