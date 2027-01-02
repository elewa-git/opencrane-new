/** @file Own the private HTTP listener that Agent Gateway uses to ask for permission. */

import { once } from 'node:events';
import { createServer, type Server } from 'node:http';

import { decisionHandler } from '@opencrane/models-decisions-handler';
import type { DecisionListener } from '@opencrane/models-decisions-contracts';
import { models } from '@opencrane/models-pricing';
import { createLogger } from '@opencrane/observability';

import type { ApproverSettings } from './main.types.ts';

/** Keep the listener private to the local gateway and the installed services. */
const loopback = '127.0.0.1';
/** Ask the operating system for an unused port when a caller supplies none. */
const automaticPort = 0;
/** Preserve the service name used by operators to find permission failures. */
const logName = 'gateway-decision';

/** Disconnect stalled requests and wait for the operating system to release the port. */
async function stopListening(server: Server): Promise<void>
{
  if (!server.listening)
    return;

  server.closeAllConnections();
  const closed = Promise.withResolvers<void>();

  /** Propagate a failed shutdown to the service owner. */
  function finished(error?: Error): void
  {
    if (error)
      closed.reject(error);
    else
      closed.resolve();
  }

  server.close(finished);
  return closed.promise;
}

/** Bind only to loopback and return the actual address once the service can accept requests. */
export async function startDecision(settings: ApproverSettings): Promise<DecisionListener>
{
  const { actor, identity, binding, providers, egress, permits, personalPreparation } = settings;
  const port = settings.port ?? automaticPort;
  const logger = settings.logger ?? createLogger(logName);
  const options = { providers, personalPreparation, egress, logger, permits };
  const handle = decisionHandler(actor, identity, binding, options);
  const server = createServer(handle);
  server.listen(port, loopback);
  await once(server, 'listening');
  const address = server.address();
  if (!address || typeof address === 'string')
    throw new Error('Decision listen failed');

  const close = stopListening.bind(undefined, server);
  return { url: `http://${loopback}:${address.port}`, models, close };
}
