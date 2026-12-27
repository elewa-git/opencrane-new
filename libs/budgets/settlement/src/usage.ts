/** @file Send checked provider reports to the Budget writer that owns the local lease. */

import type { EventStore } from '@opencrane/event-store/jetstream';
import { deliverGatewayUsage } from '@opencrane/events-effects/gateway-usage';
import type { GatewayUsageReceiver, GatewayUsageReport } from '@opencrane/events-effects/types';

/** Keep the installation and its event log with the writer that accepts provider reports. */
interface LocalWriter extends GatewayUsageReceiver
{
  /** Identify the installation whose Gateway recorded the report. */
  readonly silo: string;
  /** Record tool outcomes and denials alongside the original decision. */
  readonly store: EventStore;
}

/** Use the same reporter for polling and shutdown while the caller still holds the lease. */
export function localUsageReporter(writer: LocalWriter)
{
  const { silo, store } = writer;

  /** Let the reader advance only after the writer has handled this permit. */
  function reportUsage(report: GatewayUsageReport)
  {
    return deliverGatewayUsage(writer, report);
  }

  return { silo, store, reportUsage };
}
