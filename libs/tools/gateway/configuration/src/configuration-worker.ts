/** @file Deliver the latest saved tool settings while the worker holds the gateway lease. */
import {
  gatewayConfigurationEvent,
  gatewayConfigurationSchema,
} from '@opencrane/events-tools-gateway';
import { history } from '@opencrane/event-store/event-history';
import { gatewayConfigurationCurrent } from '@opencrane/tools-gateway-publication/generation';

import { gatewayDelivery } from '@opencrane/tools-gateway-delivery';
import { GatewayDeliveryMode } from '@opencrane/tools-gateway-delivery/types';
import { checkAndReport } from './report-check.ts';

const workerStopped = 'Gateway worker stopped';

type Options = Parameters<typeof gatewayDelivery>[0] & { requireLeader: () => Promise<void> };

/** Keep one delivery in progress for the active gateway worker. */
export function gatewayConfigurationWorker(options: Options)
{
  let stopped = false;
  let active: Promise<void> | undefined;
  let deliveredDigest: string | undefined;

  /** Stop delivery when the worker closes or loses leadership. */
  async function requireLeader()
  {
    if (stopped)
      throw new Error(workerStopped);
    await options.requireLeader();
    if (stopped)
      throw new Error(workerStopped);
  }
  const deliveryOptions = { ...options, requireLeader };
  const delivery = gatewayDelivery(deliveryOptions);

  /** Deliver the latest current request and check what the gateway received. */
  async function reconcile()
  {
    if (options.mode === GatewayDeliveryMode.Replay)
      return;
    await requireLeader();
    const rows = await history(options.store, `gateway-config-${options.silo}`, options.silo);
    /** Ignore events other than a request for gateway settings. */
    function requested(row: typeof rows[number])
    {
      return row.event.type === gatewayConfigurationEvent.type;
    }
    const requests = rows.filter(requested);
    const latest = requests.at(-1);
    if (!latest)
      return;
    const record = gatewayConfigurationSchema.parse(latest.event.data);
    const current = await gatewayConfigurationCurrent(options.store, options.silo, record);
    if (!current)
      return;
    if (record.recordDigest !== deliveredDigest) {
      await delivery.deliver(record);
      deliveredDigest = record.recordDigest;
    }
    await delivery.observe();
  }

  /** Release the current check so a later tick can run. */
  function finished()
  {
    active = undefined;
  }

  /** Share the current delivery attempt between concurrent callers. */
  function check()
  {
    if (!active)
    {
      const deliveryAttempt = reconcile();
      active = deliveryAttempt.finally(finished);
    }
    return active;
  }

  /** Skip a scheduled check while a delivery is running. */
  function tick(onError: (error: Error) => void)
  {
    if (!stopped && !active)
      void checkAndReport(check, onError, 'Gateway configuration unavailable');
  }

  /** Stop further deliveries and wait for the active attempt to finish. */
  async function close()
  {
    stopped = true;
    delivery.close();
    await active?.catch(finished);
  }
  return { check, tick, close, acknowledged: delivery.acknowledged };
}
