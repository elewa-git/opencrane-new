/** @file Exercise the real decision handler on a disposable test port without starting an app. */

import { once } from 'node:events';
import { createServer } from 'node:http';

import type { Binding } from '@opencrane/authz';
import { createLogger } from '@opencrane/observability';

import type {
  DecisionHandlerOptions, DecisionServiceIdentity,
} from '../../src/admission/decision-listener.types.ts';
import type { BudgetActor } from '../../src/budgets/actor.ts';
import { decisionHandler } from '../../src/decision.ts';

/** Allow restart tests to reuse a port and provide only the services needed by each scenario. */
type TestOptions = Partial<DecisionHandlerOptions> & { port?: number };

/** Let test clients reach the handler over HTTP while retaining control of the budget actor. */
export async function startTestDecision(
  actor: BudgetActor, identity: DecisionServiceIdentity, binding: Binding, options: TestOptions = {},
)
{
  const logger = options.logger ?? createLogger('gateway-decision');
  const handler = decisionHandler(actor, identity, binding, { ...options, logger });
  const server = createServer(handler);
  server.listen(options.port ?? 0, '127.0.0.1');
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
    const closed = once(server, 'close');
    server.close();
    await closed;
  }

  return { url: `http://127.0.0.1:${address.port}`, close };
}
