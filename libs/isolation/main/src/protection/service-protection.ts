/** @file Prepare local proof of process protection for Server and Computer to serve. */
import type { Socket } from 'node:net';

import { runnerProtected } from './runner-protection.ts';
import type { ServiceRole } from './service-protection.types.ts';

export { ProtectionRole } from './service-protection.types.ts';
export type { ServiceRole } from './service-protection.types.ts';

const requestLimitBytes = 64;
const inactivityTimeoutMs = 2_000;
const newlineByte = 10;

/** Reply only to a valid challenge while the service is ready for measurement. */
function answer(socket: Socket, bytes: Buffer, ready: () => boolean): void
{
  const request = bytes.toString('utf8');
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\n$/u.test(request))
  {
    socket.destroy();
    return;
  }
  const challenge = request.slice(0, -1);
  if (!ready())
  {
    socket.destroy();
    return;
  }
  const result = runnerProtected();
  socket.end(`${challenge}|${String(result)}\n`);
}

/** Bound the time and bytes each client may spend on one local challenge. */
function serve(socket: Socket, ready: () => boolean): void
{
  let request = Buffer.alloc(0);
  /** Wait for a complete challenge and refuse oversized input. */
  function receive(chunk: Buffer): void
  {
    if (request.length + chunk.length > requestLimitBytes)
    {
      socket.destroy();
      return;
    }
    request = Buffer.concat([request, chunk]);
    if (request.includes(newlineByte))
    {
      socket.removeListener('data', receive);
      answer(socket, request, ready);
    }
  }
  /** Release a stalled client without closing the listener. */
  function timedOut(): void
  {
    socket.destroy();
  }
  /** Keep a broken client connection from stopping the whole service. */
  function disconnected(): void
  {
    socket.destroy();
  }
  socket.setTimeout(inactivityTimeoutMs);
  socket.on('data', receive);
  socket.on('error', disconnected);
  socket.once('timeout', timedOut);
}

/**
 * Give the application a socket address and a handler only after native protection
 * succeeds. Development installations without the helper cannot provide proof.
 */
export function prepareServiceProtection(role: ServiceRole, ready: () => boolean = alwaysReady)
{
  if (runnerProtected() !== true)
    return undefined;

  /** Check readiness when the challenge arrives, even for an existing client. */
  function accept(socket: Socket): void
  {
    serve(socket, ready);
  }

  const address = `\0opencrane-private-${role}`;
  return { address, accept };
}

/** Accept checks throughout the lifetime of services that need no work in progress. */
function alwaysReady(): boolean
{
  return true;
}
