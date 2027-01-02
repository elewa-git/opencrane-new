/** @file Wait for a real bridge connection to process all earlier messages. */

import { once } from 'node:events';
import type { WebSocket } from 'ws';

/** Keep the event arguments private while preserving rejection on a socket error. */
async function waitForPong(socket: WebSocket): Promise<void>
{
  await once(socket, 'pong');
}

/** Register the listener before the ping so even a fast local reply is observed. */
export async function flushBridge(socket: WebSocket)
{
  const pong = waitForPong(socket);
  socket.ping();
  await pong;
}
