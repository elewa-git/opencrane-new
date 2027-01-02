/** @file Wait for a test listener to release its socket before reusing the fixture. */

import { once } from 'node:events';
import type { Server } from 'node:net';
import type { WebSocket } from 'ws';

/** Wait for the listener to release its socket without returning event arguments. */
export async function waitForClose(server: Server | WebSocket): Promise<void>
{
  await once(server, 'close');
}
