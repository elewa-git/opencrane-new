/** @file Simulate a last provider report reaching disk as the gateway's output closes. */
import assert from 'node:assert/strict';
import { appendFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { mock } from 'node:test';

import { BudgetActor } from '@opencrane/budgets-actor';
import type { GatewaySettings } from '@opencrane/models-gateway-runtime/types';
import type { Query } from '@opencrane/projections/db';

import { gatewayServices } from '../../../../../infra/dev-stack/private-gateway.ts';

const launch = gatewayServices.startGateway;
const monitor = gatewayServices.remoteCatalogueWatch;
let session: Query;
type LeaseProbeOptions = NonNullable<Parameters<Query['query']>[2]>;

/** Retain only the current writer's database session to simulate disconnection on shutdown. */
function rememberLease(...args: Parameters<typeof monitor>)
{
  session = args[0];
  const probe = process.env['FINAL_ROUTINE_PROBE'];
  if (probe)
    interruptRoutineProbe(probe);
  return monitor(...args);
}

/** Hold the first routine lease check after Budget has finished its own poll. */
function interruptRoutineProbe(probe: string)
{
  const directory = process.env['MODEL_STATE_DIR'];
  if (!directory)
    throw new Error('Missing private service directory');
  const marker = join(directory, 'routine-probe');
  const query = session.query.bind(session);
  const failProbe = 'fail';

  /** Listen before notifying the parent so its signal cannot arrive too early. */
  function onStop(resolve: () => void)
  {
    process.once('SIGTERM', resolve);
  }

  /** Wait for the real shutdown signal before reporting success or a lost lease. */
  async function heldQuery(sql: string, parameters: [], options: LeaseProbeOptions)
  {
    assert.equal(sql, 'SELECT 1');
    assert.equal(parameters.length, 0);
    assert.ok(Number.isFinite(options.deadline));
    const stopping = new Promise<void>(onStop);
    await writeFile(marker, '');
    await stopping;
    if (probe === failProbe)
      return disconnected();
    return query(sql, parameters, options);
  }

  /** Intercept just the next query, leaving the final leadership check intact. */
  async function afterExpiry(this: BudgetActor)
  {
    expiry.mock.restore();
    await this.expire();
    mock.method(session, 'query', heldQuery, { times: 1 });
  }

  const expiry = mock.method(BudgetActor.prototype, 'expire', afterExpiry);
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
