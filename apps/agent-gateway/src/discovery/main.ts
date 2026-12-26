/** @file Run catalogue discovery privately for the lifetime of the gateway's tool listener. */
import Fastify, { LogController, type FastifyBaseLogger } from 'fastify';

import type { EventStore } from '@opencrane/event-store/jetstream';
import type { RemoteNetwork } from '@opencrane/isolation/network/remote-https.types';
import { createLogger } from '@opencrane/observability';

import { installWorker } from './install-worker.ts';

/** Read registrations from one silo without exposing the installation route on a socket. */
export async function startDiscovery(store: EventStore, silo: string, network?: RemoteNetwork)
{
  const loggerInstance: FastifyBaseLogger = createLogger('gateway-discovery');
  const logging = { disableRequestLogging: true };
  const logController = new LogController(logging);
  const options = { loggerInstance, logController };
  const installation = Fastify(options);
  try
  {
    const worker = installWorker(installation, store, silo, network);
    worker.start();
    await installation.ready();
  }
  catch (error)
  {
    await installation.close();
    throw error;
  }

  /** Stop the timer and wait for any active check before the event store closes. */
  async function close(): Promise<void>
  {
    await installation.close();
  }

  return { close };
}
