/** @file Keep the private settlement listener open only while Budget holds the writer lease. */
import { once } from 'node:events';
import { createServer } from 'node:http';

import { settlementReceiver } from '@opencrane/budgets-writer/settlement';
import type { SettlementWriter } from '@opencrane/budgets-writer/settlement-types';

const loopback = '127.0.0.1';

/** Bind a private port after replay and return its address and shutdown operation. */
export async function startSettlement(writer: SettlementWriter, port: number)
{
  const receive = settlementReceiver(writer);
  const server = createServer(receive);
  server.listen(port, loopback);
  await once(server, 'listening');
  const address = server.address();
  if (!address || typeof address === 'string')
    throw new Error('Budget settlement listener has no port');

  /** Stop accepting jobs and wait for pending writes before releasing leadership. */
  async function close(): Promise<void>
  {
    if (!server.listening)
      return;
    await server[Symbol.asyncDispose]();
  }
  return { url: `http://${loopback}:${address.port}`, close };
}
