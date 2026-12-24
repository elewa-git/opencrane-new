/** @file Bind the private Decisions API to loopback and close active requests at shutdown. */

import { once } from 'node:events';
import { createServer } from 'node:http';
import type { Binding } from '@opencrane/authz';
import type { BudgetActor } from '@opencrane/models';
import { decisionHandler } from '@opencrane/models/decision';
import type {
  DecisionListener, DecisionServiceIdentity, DispatchOptions,
} from '@opencrane/models/decision-types';
import { models } from '@opencrane/models/pricing';
import { createLogger, type Logger } from '@opencrane/observability/logger';
import type { EgressRelayRegistry } from '@opencrane/models';
import type { ProviderVerificationOptions } from '@opencrane/models';

/** Start one decision service for signed account commands, model requests and gateway checks. */
export async function startDecision(
  actor: BudgetActor, identity: DecisionServiceIdentity,
  binding: Binding, port = 0, providers?: ProviderVerificationOptions,
  dispatchOptions?: DispatchOptions,
  egress?: EgressRelayRegistry,
  logger: Pick<Logger, 'warn'> = createLogger('gateway-decision'),
): Promise<DecisionListener> {
  const options = { providers, dispatchOptions, egress, logger };
  const handle = decisionHandler(actor, identity, binding, options);
  const server = createServer(handle);
  server.listen(port, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('Decision listen failed');
  /** Close active connections before waiting for the listener to stop. */
  async function close() {
    if (!server.listening) return;
    server.closeAllConnections();
    const closed = Promise.withResolvers<void>();
    server.close(error => error ? closed.reject(error) : closed.resolve());
    return closed.promise;
  }
  return { url: `http://127.0.0.1:${address.port}`, models, close };
}
