/** @file Disconnect the held writer session once, after the test enables the next period check. */

import { existsSync } from 'node:fs';
import { appendFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { mock } from 'node:test';

import { isEventStoreUnavailable } from '@opencrane/event-store/nats-connection';
import { BudgetActor } from '@opencrane/models/budget-actor';

import { gatewayServices } from '../../../../../infra/dev-stack/private-gateway.ts';

const monitor = gatewayServices.remoteCatalogueWatch;
const expired = 0;
const lost = 'probe failed';
const advanced = 'expiry attempted';

/** Use the same writer session as the installed Gateway and change no other database. */
function disconnectWriter(...args: Parameters<typeof monitor>)
{
  const [session, store] = args;
  const query = session.query.bind(session);
  const directory = process.env['MODEL_STATE_DIR'];
  if (!directory)
    throw new Error('Missing private service directory');
  const trace = join(directory, 'poll-lease');

  /** Throw one real broker timeout from a lease probe, then let retries succeed. */
  async function disconnected(): Promise<never>
  {
    session.query = query;
    try
    {
      await store.head(undefined, expired);
    }
    catch (failure)
    {
      if (isEventStoreUnavailable(failure))
        await appendFile(trace, lost);
      throw failure;
    }
    throw new Error('An expired event store read succeeded');
  }

  /** Record any attempt to expire a reservation without a working session. */
  async function attemptedExpiry()
  {
    await appendFile(trace, advanced);
  }

  /** Wait for readiness and initial delivery before interrupting exactly one pass. */
  async function loseLease(this: BudgetActor)
  {
    period.mock.restore();
    await this.period();
    if (!existsSync(trace))
    {
      period = mock.method(BudgetActor.prototype, 'period', loseLease);
      return;
    }
    this.expire = attemptedExpiry;
    session.query = disconnected;
  }

  let period = mock.method(BudgetActor.prototype, 'period', loseLease);
  return monitor(...args);
}

gatewayServices.remoteCatalogueWatch = disconnectWriter;

const launch = gatewayServices.startGateway;
const keys = '/jwks.json';
const refused = 'ECONNREFUSED';
const unreachable = '|closed';
const reachable = '|listening';

/** Check only whether Approver accepts HTTP requests as the Gateway child starts draining. */
async function observeApprover(settings: Parameters<typeof launch>[0])
{
  const gateway = await launch(settings);
  const endpoint = new URL(keys, settings.decisionUrl);
  const trace = join(dirname(settings.usageFile), 'poll-lease');

  /** Record a refused connection separately from a working endpoint or a different fault. */
  async function probe()
  {
    try
    {
      const response = await fetch(endpoint);
      await response.body?.cancel();
      await appendFile(trace, reachable);
    }
    catch (failure)
    {
      if (!(failure instanceof Error) || !(failure.cause instanceof Error))
        throw failure;
      const cause = failure.cause;
      if (!('code' in cause) || cause.code !== refused)
        throw failure;
      await appendFile(trace, unreachable);
    }
  }

  /** Let the real child release its ports even if the observation failed. */
  async function stop(signal?: NodeJS.Signals)
  {
    try
    {
      await probe();
    }
    finally
    {
      await gateway.stop(signal);
    }
  }

  return { healthy: gateway.healthy.bind(gateway), stop };
}

gatewayServices.startGateway = observeApprover;
