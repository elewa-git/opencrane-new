import { createServer, type Socket } from 'node:net';
import { runnerProtected } from './runner-protection.ts';

import type { ServiceRole } from './service-protection.types.ts';
export type { ServiceRole } from './service-protection.types.ts';

/** Reply only to a valid challenge while the service is ready for measurement. */
function answer(socket: Socket, bytes: Buffer, ready: () => boolean): void {
  const request = bytes.toString('utf8');
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\n$/u.test(request)) {
    socket.destroy();
    return;
  }
  const challenge = request.slice(0, -1);
  if (!ready()) {
    socket.destroy();
    return;
  }
  const result = runnerProtected();
  socket.end(`${challenge}|${String(result)}\n`);
}

/** Bound the time and bytes each client may spend on one local challenge. */
function serve(socket: Socket, ready: () => boolean): void {
  let request = Buffer.alloc(0);
  /** Wait for a complete challenge and refuse oversized input. */
  function receive(chunk: Buffer): void {
    if (request.length + chunk.length > 64) {
      socket.destroy();
      return;
    }
    request = Buffer.concat([request, chunk]);
    if (request.includes(10)) {
      socket.removeListener('data', receive);
      answer(socket, request, ready);
    }
  }
  /** Release a stalled client without closing the listener. */
  function timedOut(): void {
    socket.destroy();
  }
  /** Keep a broken client connection from stopping the whole service. */
  function disconnected(): void {
    socket.destroy();
  }
  socket.setTimeout(2_000);
  socket.on('data', receive);
  socket.on('error', disconnected);
  socket.once('timeout', timedOut);
}

/** Open the local socket only when the native helper proves process protection. */
export async function startServiceProtection(role: ServiceRole,
  ready: () => boolean = alwaysReady): Promise<void> {
  const result = runnerProtected();
  if (result !== true) {
    // Development installations without the native helper cannot provide proof.
    return;
  }
  /** Check readiness when the challenge arrives, even for an existing client. */
  function guardedServe(socket: Socket): void {
    serve(socket, ready);
  }
  const server = createServer(guardedServe);
  const address = `\0opencrane-private-${role}`;
  await new Promise<void>(/** Refuse startup on a bind error. */ function listen(resolve, reject) {
    server.once('error', reject);
    server.listen(address, /** Finish startup once bound. */ function ready() {
      server.off('error', reject);
      resolve();
    });
  });
}

/** Accept checks throughout the lifetime of services that need no work in progress. */
function alwaysReady(): boolean {
  return true;
}
