/** @file Open the WebSocket used by Computer and Memory tests to reach a local bridge. */

import { once } from 'node:events';
import { WebSocket } from 'ws';

/** Wait for the running Computer to accept the test credential before sending a frame. */
export async function openComputerBridge(url: string, credential: string): Promise<WebSocket> {
  const options = { headers: { 'x-bridge-token': credential } };
  const socket = new WebSocket(`${url.replace('http:', 'ws:')}/bridge`, options);
  await once(socket, 'open');
  return socket;
}
