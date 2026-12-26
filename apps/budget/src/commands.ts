/** @file Accept signed limit changes from Gateway only while the existing writer holds its lease. */

import type { IncomingMessage, ServerResponse } from 'node:http';
import { TLSSocket } from 'node:tls';

import {
  BudgetCommandIdentity, budgetCommandTls, budgetGateway,
} from '@opencrane/budgets-commands/transport';
import type { BudgetCommandCredentials } from '@opencrane/budgets-commands/transport.types';
import { changeBudget } from '@opencrane/models/gateway-commands';
import { budgetCommandPath } from '@opencrane/protocol-models-budgets';

import { checkLease } from './command/lease.ts';
import { startBudgetListener } from './command/listener.ts';
import type { BudgetCommandSettings } from './commands.types.ts';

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
  await checkLease(locked);
  response.setHeader('content-type', 'application/json');
  await changeBudget(request, response, actor, identity, binding);
}

/** Drain accepted writes even when the Gateway no longer waits for its receipt. */
export async function startBudgetCommands(
  settings: BudgetCommandSettings, port: number, credentials: BudgetCommandCredentials,
  namespace?: string,
)
{
  const tls = budgetCommandTls(credentials, BudgetCommandIdentity.Writer, namespace);

  /** Keep signature verification and the original writer session together on this port. */
  function acceptCommand(request: IncomingMessage, response: ServerResponse)
  {
    return receive(request, response, settings);
  }

  return startBudgetListener(port, tls, acceptCommand);
}
