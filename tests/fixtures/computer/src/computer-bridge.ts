/** @file Give local Computer bridge tests an HTTP listener and an authenticated WebSocket client. */

import { once } from 'node:events';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { WebSocket } from 'ws';

/** Wait for the running Computer to accept the test credential before sending a frame. */
export async function openComputerBridge(url: string, credential: string): Promise<WebSocket>
{
  const options = { headers: { 'x-bridge-token': credential } };
  const socket = new WebSocket(`${url.replace('http:', 'ws:')}/bridge`, options);
  await once(socket, 'open');
  return socket;
}

/**
 * Use a loopback port chosen by the host and keep it across Computer restarts.
 * The caller must close the server once all channels have disconnected.
 */
export function computerListener(server = createServer())
{
  /** Wait for the first connection address or reuse it after a channel restart. */
  async function listen(): Promise<AddressInfo>
  {
    if (!server.listening) {
      server.listen(0, '127.0.0.1');
      await once(server, 'listening');
    }
    const address = server.address();
    if (!address || typeof address === 'string')
      throw new Error('No Computer bridge port');

    return address;
  }

  /** Connect a test client after a new channel starts or the previous one is restored. */
  async function connect(credential: string)
  {
    const address = await listen();
    return openComputerBridge(`http://127.0.0.1:${address.port}`, credential);
  }

  return { server, listen, connect };
}
