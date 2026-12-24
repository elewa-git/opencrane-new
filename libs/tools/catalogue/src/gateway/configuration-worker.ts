/** @file Deliver the latest saved tool settings while the worker holds the gateway lease. */
import { gatewayConfigurationSchema } from '@opencrane/events-tools-gateway';
import { history } from '@opencrane/event-store';
import { gatewayConfigurationCurrent } from '@opencrane/models';
import { gatewayDelivery } from './gateway-delivery.ts';

type Options = Parameters<typeof gatewayDelivery>[0] & { requireLeader: () => Promise<void> };

/** Keep one delivery in progress for the active gateway worker. */
export function gatewayConfigurationWorker(options: Options) {
  let stopped = false;
  let active: Promise<void> | undefined;
  let deliveredDigest: string | undefined;
  /** Stop delivery when the worker closes or loses leadership. */
  async function requireLeader() {
    if (stopped) throw new Error('Gateway worker stopped');
    await options.requireLeader();
    if (stopped) throw new Error('Gateway worker stopped');
  }
  const deliveryOptions = { ...options, requireLeader };
  const delivery = gatewayDelivery(deliveryOptions);
  /** Deliver the latest current request and check what the gateway received. */
  async function reconcile() {
    if (options.mode === 'replay') return;
    await requireLeader();
    const rows = await history(options.store, `gateway-config-${options.silo}`, options.silo);
    /** Ignore events other than a request for gateway settings. */
    function requested(row: typeof rows[number]) {
      return row.event.type === 'gateway.configuration_requested';
    }
    const requests = rows.filter(requested);
    const latest = requests.at(-1);
    if (!latest) return;
    const record = gatewayConfigurationSchema.parse(latest.event.data);
    if (!await gatewayConfigurationCurrent(options.store, options.silo, record)) return;
    if (record.recordDigest !== deliveredDigest) {
      await delivery.deliver(record);
      deliveredDigest = record.recordDigest;
    }
    await delivery.observe();
  }
  /** Release the current check so a later tick can run. */
  function finished() {
    active = undefined;
  }
  /** Share the current delivery attempt between concurrent callers. */
  function check() {
    active ??= reconcile().finally(finished);
    return active;
  }
  /** Skip a scheduled check while a delivery is running. */
  function tick(onError: (error: unknown) => void) {
    if (!stopped && !active) void check().catch(onError);
  }
  /** Stop further deliveries and wait for the active attempt to finish. */
  async function close() {
    stopped = true;
    delivery.close();
    await active?.catch(finished);
  }
  return { check, tick, close, acknowledged: delivery.acknowledged };
}
