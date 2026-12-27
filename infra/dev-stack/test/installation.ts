/** @file Connect integration tests to the gateway installer with a local network fixture. */
import type { FastifyInstance } from 'fastify';

import type { EventStore } from '@opencrane/event-store/jetstream';
import type { RemoteNetwork } from '@opencrane/isolation/network/remote-https.types';

import { catalogueAccess } from '../private-gateway.ts';
import { installWorker as registerInstallation } from '../../../apps/agent-gateway/src/discovery/install-worker.ts';

/** Refuse unexpected name lookups in tests that exercise only stored or hosted registrations. */
function refuseLookup(): Promise<never>
{
  return Promise.reject(new Error('A remote installation test must supply its own resolver'));
}

/** Use the test's Fastify instance to exercise private routes without opening a public port. */
export function installWorker(
  app: FastifyInstance,
  store: EventStore,
  silo: string,
  network: RemoteNetwork = {},
)
{
  const transport = { ...network, resolve: network.resolve ?? refuseLookup };
  const access = catalogueAccess(store, silo, transport);
  return registerInstallation(app, store, silo, access);
}
