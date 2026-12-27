/** @file Accept signed limit changes from Gateway only while the existing writer holds its lease. */

import type { IncomingMessage, ServerResponse } from 'node:http';
import { TLSSocket } from 'node:tls';

import {
  BudgetCommandIdentity, budgetCommandTls, budgetGateway,
} from '@opencrane/budgets-commands/transport';
import type { BudgetCommandCredentials } from '@opencrane/budgets-commands/transport.types';
import type { SignedCommandHandler } from '@opencrane/models-decisions-commands/types';
import { changeBudget } from '@opencrane/models-gateway-service-commands';
import { budgetCommandPath } from '@opencrane/protocol-models-budgets';

import { checkLease } from './command/lease.ts';
import { startBudgetListener } from './command/listener.ts';
import type { BudgetCommandSettings } from './commands.types.ts';

/** Tie each access confirmation to the same database session that started this writer. */
export function spendingCommand(settings: BudgetCommandSettings): SignedCommandHandler
{
  const { actor, binding, identity, locked } = settings;
  const requireLease = checkLease.bind(undefined, locked);
  const authority = { binding, identity, requireLease };

  /** Never send the writer's database handle or signing keys to Gateway. */
  function change(request: IncomingMessage, response: ServerResponse)
  {
    return changeBudget(request, response, actor, authority);
  }

  return change;
}

/** Keep settlement, dispatch and ordinary service commands off this dedicated socket. */
async function receive(
  request: IncomingMessage, response: ServerResponse,
  settings: BudgetCommandSettings, command: SignedCommandHandler,
)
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
  await checkLease(settings.locked);
  response.setHeader('content-type', 'application/json');
  await command(request, response);
}

/** Drain accepted writes even when the Gateway no longer waits for its receipt. */
export async function startBudgetCommands(
  settings: BudgetCommandSettings, port: number, credentials: BudgetCommandCredentials,
  namespace?: string,
)
{
  const tls = budgetCommandTls(credentials, BudgetCommandIdentity.Writer, namespace);

  const command = spendingCommand(settings);

  /** Keep signature verification and the original writer session together on this port. */
  function acceptCommand(request: IncomingMessage, response: ServerResponse)
  {
    return receive(request, response, settings, command);
  }

  return startBudgetListener(port, tls, acceptCommand);
}
