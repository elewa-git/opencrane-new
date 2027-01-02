/** @file Keep the private settlement listener open only while Budget holds the writer lease. */
import { once } from 'node:events';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { createServer as createSecureServer } from 'node:https';
import { TLSSocket } from 'node:tls';

import {
  SettlementIdentity, settlementDispatcher, settlementTls,
} from '@opencrane/budgets-commands/transport';
import type { BudgetCommandCredentials } from '@opencrane/budgets-commands/transport.types';
import { settlementReceiver } from '@opencrane/budgets-writer/settlement';
import { settlementTimeoutMs, type SettlementWriter } from '@opencrane/budgets-writer/settlement-types';
import type { Db } from '@opencrane/projections/db';

import { checkLease } from './command/lease.ts';

const loopback = '127.0.0.1';

/** Drain an accepted reference before releasing the lease on either private connection. */
async function listenForSettlement(
  writer: SettlementWriter, port: number, tls?: ReturnType<typeof settlementTls>,
)
{
  const receive = settlementReceiver(writer);
  const active = new Map<IncomingMessage, Promise<void>>();
  let shutdown: Promise<void> | undefined;

  /** A client may disconnect while the writer is still applying the saved event. */
  function handle(request: IncomingMessage, response: ServerResponse): void
  {
    if (tls && (!(request.socket instanceof TLSSocket) || !settlementDispatcher(request.socket)))
    {
      request.destroy();
      return;
    }
    const work = receive(request, response);
    active.set(request, work);

    /** Forget a request only after the writer has finished its work. */
    function finished(): void
    {
      active.delete(request);
    }
    void work.finally(finished);
  }

  const options = {
    ...tls, requestCert: true, handshakeTimeout: settlementTimeoutMs,
    requestTimeout: settlementTimeoutMs, headersTimeout: settlementTimeoutMs,
  };
  const server = tls ? createSecureServer(options, handle) : createServer(handle);
  if (tls)
    server.maxRequestsPerSocket = 1;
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
  return { port: address.port, close };
}

/** Keep the installed local address and shutdown contract unchanged. */
export async function startSettlement(writer: SettlementWriter, port: number)
{
  const listener = await listenForSettlement(writer, port);
  return { url: `http://${loopback}:${listener.port}`, close: listener.close };
}

/** Check the current lease after decoding each reference and before touching the charge. */
export async function startPrivateSettlement(
  writer: SettlementWriter, locked: Db, port: number, credentials: BudgetCommandCredentials,
  namespace?: string,
)
{
  const tls = settlementTls(credentials, SettlementIdentity.Writer, namespace);
  await checkLease(locked);

  /** Settle only from the recorded permit and event under this lease. */
  async function settleRecorded(permitId: string, eventId: string)
  {
    await checkLease(locked);
    await writer.settleRecorded(permitId, eventId);
  }

  /** Let the writer compare this loss with the saved Computer history. */
  async function computerLostRecorded(subject: string, eventId: string)
  {
    await checkLease(locked);
    await writer.computerLostRecorded(subject, eventId);
  }

  const guarded = { silo: writer.silo, store: writer.store, settleRecorded, computerLostRecorded };
  return listenForSettlement(guarded, port, tls);
}
