/** @file Keep the private settlement listener open only while Budget holds the writer lease. */
import { once } from 'node:events';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';

import { settlementReceiver } from '@opencrane/budgets-writer/settlement';
import type { SettlementWriter } from '@opencrane/budgets-writer/settlement-types';

const loopback = '127.0.0.1';

/** Bind a private port after replay and return its address and shutdown operation. */
export async function startSettlement(writer: SettlementWriter, port: number)
{
  const receive = settlementReceiver(writer);
  const active = new Map<IncomingMessage, Promise<void>>();
  let shutdown: Promise<void> | undefined;

  /** A client may disconnect while the writer is still applying the saved event. */
  function handle(request: IncomingMessage, response: ServerResponse): void
  {
    const work = receive(request, response);
    active.set(request, work);

    /** Forget a request only after the writer has finished its work. */
    function finished(): void
    {
      active.delete(request);
    }
    void work.finally(finished);
  }

  const server = createServer(handle);
  server.listen(port, loopback);
  await once(server, 'listening');
  const address = server.address();
  if (!address || typeof address === 'string')
    throw new Error('Budget settlement listener has no port');

  /** Interrupt partial bodies and keep the lease until every write or refusal has finished. */
  async function drain(): Promise<void>
  {
    const stopped = server[Symbol.asyncDispose]();
    for (const request of active.keys())
    {
      if (!request.complete)
        request.destroy();
    }
    await stopped;
    await Promise.all(active.values());
  }

  /** Give every caller the same shutdown result, even after the port is closed. */
  function close(): Promise<void>
  {
    shutdown ??= drain();
    return shutdown;
  }
  return { url: `http://${loopback}:${address.port}`, close };
}
