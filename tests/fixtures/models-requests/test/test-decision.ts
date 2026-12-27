/** @file Exercise the real decision handler on a disposable test port without starting an app. */

import { once } from 'node:events';
import { createServer } from 'node:http';
import type { IncomingMessage, ServerResponse } from 'node:http';

import type { Binding } from '@opencrane/authz/client';
import { memoryPreparation } from '@opencrane/tools-dispatch/memory';
import { settlementReceiver } from '@opencrane/budgets-writer/settlement';
import { createLogger } from '@opencrane/observability';

import type {
  DecisionHandlerOptions, DecisionServiceIdentity, DispatchOptions,
} from '@opencrane/models-decisions-contracts';
import type { BudgetActor } from '@opencrane/budgets-actor';
import { commandRoutes, gatewayCommands } from '@opencrane/models-gateway-service-commands';
import { decisionHandler } from '@opencrane/models-decisions-handler';
import { mcpDispatch, toolDispatchServices } from '@opencrane/models/mcp-dispatch';
import type { send } from './model-request.ts';
import { testSpending } from './spending.ts';

/** Allow restart tests to reuse a port and provide only the services needed by each scenario. */
type TestOptions = Pick<Partial<DecisionHandlerOptions>, 'providers' | 'logger' | 'egress'> & {
  dispatchOptions?: DispatchOptions | undefined;
  port?: number;
  budgetPort?: number;
};

/** Keep both addresses only when a restarting caller still has clients for them. */
export function restartPorts(decisionUrl: string, budgetUrl: string)
{
  const decision = new URL(decisionUrl);
  const budget = new URL(budgetUrl);
  const port = Number(decision.port);
  const budgetPort = Number(budget.port);
  return { port, budgetPort };
}

/** Open a disposable test socket. Report rejected commands even when the client disconnected. */
export async function listen(handler: Parameters<typeof send>[0], port = 0)
{
  const active = new Set<Promise<void>>();
  const failures: Error[] = [];

  /** Keep the failure for the test without disclosing private details to the caller. */
  async function serve(request: IncomingMessage, response: ServerResponse): Promise<void>
  {
    try
    {
      await handler(request, response);
    }
    catch (cause)
    {
      const failure = cause instanceof Error ? cause : new Error('Test handler failed', { cause });
      failures.push(failure);
      if (response.writableEnded || response.destroyed)
        return;
      if (response.headersSent)
      {
        response.destroy();
        return;
      }
      response.writeHead(500);
      response.end();
    }
  }

  /** Give Node a synchronous listener and retain ongoing work until shutdown. */
  function receive(request: IncomingMessage, response: ServerResponse): void
  {
    const work = serve(request, response);
    active.add(work);

    /** Release a completed request without hiding a rejected promise. */
    function finished(): void
    {
      active.delete(work);
    }

    void work.then(finished);
  }

  const server = createServer(receive);
  server.listen(port, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  if (!address || typeof address === 'string')
    throw new Error('Decision fixture has no private port');

  /** Close outstanding test requests before releasing the port for another scenario. */
  async function close(): Promise<void>
  {
    if (!server.listening)
      return;
    server.closeAllConnections();
    const closed = Promise.withResolvers<void>();

    /** Surface a failure to close the test listener to the caller taking over its port. */
    function finished(error?: Error): void
    {
      if (error)
        closed.reject(error);
      else
        closed.resolve();
    }

    server.close(finished);
    await closed.promise;
    await Promise.all(active);
    const firstFailure = failures[0];
    if (failures.length === 1 && firstFailure)
      throw firstFailure;
    if (failures.length)
      throw new AggregateError(failures, 'Private test handlers failed');
  }

  return { url: `http://127.0.0.1:${address.port}`, close };
}

/** Run the same permit exchange as the installed services, each on its own port. */
export async function startTestDecision(
  actor: BudgetActor, identity: DecisionServiceIdentity, binding: Binding, options: TestOptions = {},
)
{
  const logger = options.logger ?? createLogger('gateway-decision');
  const dispatchServices = toolDispatchServices(actor);
  const tools = mcpDispatch(dispatchServices, options.dispatchOptions);
  const { permits: issuer, receive, personalPreparation } = tools;
  const preparationRoute = memoryPreparation(options.dispatchOptions?.routes ?? []);
  const permits = { ...issuer, preparationRoute };
  const { providers, egress } = options;
  const settings = { providers, egress, permits, personalPreparation, logger };
  const handler = decisionHandler(actor, identity, binding, settings);
  const decision = await listen(handler, options.port);
  let budget: Awaited<ReturnType<typeof listen>> | undefined;
  let commands: Awaited<ReturnType<typeof listen>> | undefined;
  try
  {
    const childStart = options.dispatchOptions?.childStart;
    const budgetCommand = testSpending(actor, identity, binding);
    const handlers = { childStart, budget: budgetCommand };
    const routes = commandRoutes(actor, identity, binding, options.providers, handlers);
    const service = gatewayCommands(routes);
    commands = await listen(service);
    const closeCommands = commands.close;
    const settle = settlementReceiver(actor);

    budget = await listen(settle, options.budgetPort);
    const closeBudget = budget.close;
    const tools = await listen(receive);

    /** Release all four test ports before the fixture restarts with a new writer. */
    async function close(): Promise<void>
    {
      await Promise.all([closeCommands(), tools.close(), decision.close(), closeBudget()]);
    }
    return {
      url: decision.url, commandUrl: commands.url, dispatchUrl: tools.url, budgetUrl: budget.url, close,
    };
  }
  catch (error)
  {
    await Promise.all([commands?.close(), budget?.close(), decision.close()]);
    throw error;
  }
}
