/** @file Accept signed limit changes from Gateway only while the existing writer holds its lease. */

import { once } from 'node:events';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { createServer } from 'node:https';
import type { Socket } from 'node:net';
import { TLSSocket } from 'node:tls';

import {
  BudgetCommandIdentity, budgetCommandHost, budgetCommandTimeoutMs, budgetCommandTls, budgetGateway,
} from '@opencrane/budgets-commands/transport';
import type { BudgetCommandCredentials } from '@opencrane/budgets-commands/transport.types';
import { changeBudget } from '@opencrane/models/gateway-commands';
import { createLogger } from '@opencrane/observability';
import { budgetCommandPath } from '@opencrane/protocol-models-budgets';

import type { BudgetCommandSettings } from './commands.types.ts';

const logger = createLogger('budget-commands');

/** Keep settlement, dispatch and ordinary service commands off this dedicated socket. */
async function receive(request: IncomingMessage, response: ServerResponse, settings: BudgetCommandSettings)
{
  if (!(request.socket instanceof TLSSocket) || !budgetGateway(request.socket)) {
    request.destroy();
    return;
  }
  if (request.method !== 'POST' || request.url !== budgetCommandPath) {
    response.writeHead(404);
    response.end();
    return;
  }
  const { locked, actor, binding, identity } = settings;
  const options = { deadline: performance.now() + budgetCommandTimeoutMs };
  await locked.query('SELECT 1', [], options);
  response.setHeader('content-type', 'application/json');
  await changeBudget(request, response, actor, identity, binding);
}

/** Drain accepted writes even when the Gateway no longer waits for its receipt. */
export async function startBudgetCommands(
  settings: BudgetCommandSettings, port: number, credentials: BudgetCommandCredentials,
)
{
  const tls = budgetCommandTls(credentials, BudgetCommandIdentity.Writer);
  const options = {
    ...tls, requestCert: true, handshakeTimeout: budgetCommandTimeoutMs,
    requestTimeout: budgetCommandTimeoutMs, headersTimeout: budgetCommandTimeoutMs,
  };
  const active = new Map<IncomingMessage, Promise<void>>();
  const sockets = new Set<Socket>();
  let closing: Promise<void> | undefined;

  /** Refuse any service failure without exposing the signed body or the database connection. */
  async function handle(request: IncomingMessage, response: ServerResponse)
  {
    try {
      await receive(request, response, settings);
    } catch (cause) {
      const errorName = cause instanceof Error ? cause.name : Error.name;
      const details = { errorName };
      logger.warn(details, 'Budget command listener unavailable');
      response.destroy();
    } finally {
      active.delete(request);
    }
  }

  /** Refuse late commands once shutdown has started. */
  function accept(request: IncomingMessage, response: ServerResponse)
  {
    if (closing) {
      request.destroy();
      return;
    }
    const work = handle(request, response);
    active.set(request, work);
  }

  /** Include connections still waiting for their client certificate. */
  function track(socket: Socket)
  {
    sockets.add(socket);

    /** Forget a peer as soon as its connection closes. */
    function forget()
    {
      sockets.delete(socket);
    }
    socket.once('close', forget);
  }

  const server = createServer(options, accept);
  server.maxRequestsPerSocket = 1;
  server.on('connection', track);
  server.listen(port, budgetCommandHost);
  await once(server, 'listening');
  const address = server.address();
  if (!address || typeof address === 'string') {
    await server[Symbol.asyncDispose]();
    throw new Error('Budget command listener has no port');
  }

  /** Stop uploads and handshakes without dropping the writer lease during an append. */
  async function drain()
  {
    const stopped = server[Symbol.asyncDispose]();
    for (const request of active.keys()) {
      if (!request.complete)
        request.destroy();
    }
    await Promise.all(active.values());
    for (const socket of sockets)
      socket.destroy();
    await stopped;
  }

  /** Wait for the same drain on repeated shutdown requests. */
  function close()
  {
    closing ??= drain();
    return closing;
  }

  return { port: address.port, close };
}
