/** @file Give the usage fixture a real Gateway reporter without importing a second app into Budget. */

import type { BudgetCommandCredentials } from '@opencrane/budgets-commands/transport.types';
import type { GatewayUsageReporter } from '@opencrane/models/gateway-types';

import { gatewayUsageReader } from '../../../apps/agent-gateway/src/commands/usage-reader.ts';
import { usageClient } from '../../../apps/agent-gateway/src/commands/usage.ts';

/** Keep tool and denial evidence on the Gateway side of the test connection. */
export function usageReporter(
  log: Pick<GatewayUsageReporter, 'silo' | 'store'>, port: number,
  credentials: BudgetCommandCredentials, namespace?: string,
): GatewayUsageReporter
{
  const reportUsage = usageClient(port, credentials, namespace);
  return { silo: log.silo, store: log.store, reportUsage };
}

/** Run the installed Gateway reader with a private reporter and disposable service roles. */
export function privateUsageReader(
  directory: string, log: Pick<GatewayUsageReporter, 'silo' | 'store'>, port: number,
  credentials: BudgetCommandCredentials, namespace: string,
)
{
  const reporter = usageReporter(log, port, credentials, namespace);
  return gatewayUsageReader(directory, reporter);
}
