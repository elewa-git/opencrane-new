/** @file Disconnect the held writer session once, after the test enables the next period check. */

import { existsSync } from 'node:fs';
import { appendFile } from 'node:fs/promises';
import { join } from 'node:path';

import { isEventStoreUnavailable } from '@opencrane/event-store/nats-connection';
import { BudgetActor } from '@opencrane/models/budget-actor';

import { gatewayServices } from '../../../../../infra/dev-stack/private-gateway.ts';

const monitor = gatewayServices.remoteCatalogueWatch;
const period = BudgetActor.prototype.period;
const expired = 0;
const lost = 'probe failed';
const advanced = 'expiry attempted';

/** Use the same writer session as the installed Gateway and change no other database. */
function disconnectWriter(...args: Parameters<typeof monitor>)
{
  const [session, store] = args;
  const query = session.query;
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
    await period.call(this);
    if (!existsSync(trace))
      return;
    this.period = period;
    this.expire = attemptedExpiry;
    session.query = disconnected;
  }

  BudgetActor.prototype.period = loseLease;
  return monitor(...args);
}

gatewayServices.remoteCatalogueWatch = disconnectWriter;
