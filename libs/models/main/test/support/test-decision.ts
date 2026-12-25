/** @file Exercise the real decision handler on a disposable test port without starting an app. */

import { once } from 'node:events';
import { createServer } from 'node:http';
import type { IncomingMessage, RequestListener, ServerResponse } from 'node:http';

import type { Binding } from '@opencrane/authz';
import { settlementReceiver } from '@opencrane/budgets-writer/settlement';
import { createLogger } from '@opencrane/observability';

import type {
  DecisionHandlerOptions, DecisionServiceIdentity,
} from '../../src/admission/decision-listener.types.ts';
import type { BudgetActor } from '../../src/budgets/actor.ts';
import { decisionHandler } from '../../src/decision.ts';
import { mcpDispatch } from '../../src/mcp-dispatch.ts';

/** Allow restart tests to reuse a port and provide only the services needed by each scenario. */
type TestOptions = Partial<DecisionHandlerOptions> & { port?: number; budgetPort?: number };

// Settlement keeps its own address, so remember which one belongs to each decision port.
const settlementPorts = new Map<number, number>();

/** A replacement on the same decision port also takes over the settlement address in use. */
function settlementPort(options: TestOptions): number | undefined
{
  if (options.budgetPort !== undefined || options.port === undefined)
    return options.budgetPort;
  return settlementPorts.get(options.port);
}

/** Read the port assigned to a loopback listener from its address. */
function portOf(url: string): number
{
  const address = new URL(url);
  return Number(address.port);
}

/** Open a disposable loopback socket for a single HTTP handler. */
async function listen(handler: RequestListener, port = 0)
{
  const server = createServer(handler);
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
  }

  return { url: `http://127.0.0.1:${address.port}`, close };
}

/** Run the same permit exchange as the installed services, each on its own port. */
export async function startTestDecision(
  actor: BudgetActor, identity: DecisionServiceIdentity, binding: Binding, options: TestOptions = {},
)
{
  const logger = options.logger ?? createLogger('gateway-decision');
  const { permits, receive } = mcpDispatch(actor, options.dispatchOptions);
  const settings = { ...options, permits, logger };
  const handler = decisionHandler(actor, identity, binding, settings);
  const decision = await listen(handler, options.port);
  let tools: Awaited<ReturnType<typeof listen>> | undefined;
  try
  {
    tools = await listen(receive);
    const closeTools = tools.close;
    const settle = settlementReceiver(actor);

    /** Serve settlement on its own port while the fixture controls the writer lifetime. */
    function handleSettlement(request: IncomingMessage, response: ServerResponse): void
    {
      void settle(request, response);
    }
    const budget = await listen(handleSettlement, settlementPort(options));
    settlementPorts.set(portOf(decision.url), portOf(budget.url));

    /** Release all three test ports before the fixture restarts with a new writer. */
    async function close(): Promise<void>
    {
      await Promise.all([closeTools(), decision.close(), budget.close()]);
    }
    return { url: decision.url, dispatchUrl: tools.url, budgetUrl: budget.url, close };
  }
  catch (error)
  {
    await Promise.all([tools?.close(), decision.close()]);
    throw error;
  }
}
