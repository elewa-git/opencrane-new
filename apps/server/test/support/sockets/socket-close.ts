/** @file Wait for the code and reason sent when a Server WebSocket closes. */

import { once } from 'node:events';
import type { WebSocket } from 'ws';
import { z } from 'zod';

const closeEvent = z.tuple([z.number(), z.instanceof(Buffer)]);

/** Listen before the action that can close the socket so a fast refusal cannot be missed. */
export async function socketClose(socket: WebSocket)
{
  return closeEvent.parse(await once(socket, 'close'));
}
