/** @file Identify the executor connection that a test may redirect to a local socket. */

import type { NetConnectOpts } from 'node:net';

const executorSocket = '/run/executor/private.sock';

/** Leave TCP and plain path connections untouched when replacing the private process. */
export function opensPrivateSession(destination: NetConnectOpts | string | number): boolean
{
  return typeof destination === 'object' && destination !== null &&
    'path' in destination && destination.path === executorSocket;
}
