/** @file Simulate a last provider report reaching disk as the gateway's output closes. */
import { appendFile } from 'node:fs/promises';

import type { GatewaySettings } from '@opencrane/models-gateway-runtime/types';
import type { Query } from '@opencrane/projections/db';

import { gatewayServices } from '../../../../../infra/dev-stack/private-gateway.ts';

const launch = gatewayServices.startGateway;
const monitor = gatewayServices.remoteCatalogueWatch;
let session: Query;

/** Retain only the current writer's database session to simulate disconnection on shutdown. */
function rememberLease(...args: Parameters<typeof monitor>)
{
  session = args[0];
  return monitor(...args);
}

/** Make a lost session refuse further queries without disrupting any other database. */
function disconnected(): Promise<never>
{
  return Promise.reject(new Error('Database session unavailable'));
}

/** Keep the real process, ports and readiness check in the shutdown test. */
async function observeFinalUsage(settings: GatewaySettings)
{
  const gateway = await launch(settings);

  /** Publish the test report after the last poll, before stop resolves. */
  async function stop(signal?: NodeJS.Signals)
  {
    await gateway.stop(signal);
    const report = process.env['FINAL_GATEWAY_REPORT'];
    if (!report)
      throw new Error('Missing final gateway report');
    await appendFile(settings.usageFile, report);
    if (process.env['LOSE_GATEWAY_LEASE'])
      session.query = disconnected;
  }

  return { healthy: gateway.healthy.bind(gateway), stop };
}
gatewayServices.remoteCatalogueWatch = rememberLease;
gatewayServices.startGateway = observeFinalUsage;
