/** @file Wait for the leased Budget writer to acknowledge one validated provider report. */

import type { IncomingMessage } from 'node:http';
import { request } from 'node:https';

import {
  UsageIdentity, budgetCommandHost, budgetCommandTimeoutMs, budgetServiceName, checkUsageWriter,
  usagePath, usageTls,
} from '@opencrane/budgets-commands/transport';
import type { BudgetCommandCredentials } from '@opencrane/budgets-commands/transport.types';
import { gatewayUsageReceipt, gatewayUsageReport } from '@opencrane/events-effects/gateway-usage';
import type { GatewayUsageReport } from '@opencrane/events-effects/types';
import { readSignedBytes } from '@opencrane/models-decision-request';

const maximumPort = 65_535;
const unavailable = 'Usage receipt unavailable';

/** Bind a single reporter to its own client role with no retries or local writer fallback. */
export function usageClient(
  port: number, credentials: BudgetCommandCredentials, namespace?: string,
)
{
  if (!Number.isInteger(port) || port < 1 || port > maximumPort)
    throw new Error(unavailable);
  const host = namespace === undefined ? budgetCommandHost : budgetServiceName(namespace);
  const tls = usageTls(credentials, UsageIdentity.Gateway);

  /** Leave the line pending on a lost reply, malformed receipt or different permit. */
  async function reportUsage(report: GatewayUsageReport)
  {
    const checked = gatewayUsageReport.parse(report);
    const headers = { 'content-type': 'application/json' };
    const options = {
      ...tls, checkServerIdentity: checkUsageWriter, host, port, method: 'POST', path: usagePath,
      agent: false as const, headers, signal: AbortSignal.timeout(budgetCommandTimeoutMs),
    };
    const incoming = Promise.withResolvers<IncomingMessage>();
    const message = request(options, incoming.resolve);
    message.once('error', incoming.reject);
    message.end(JSON.stringify(checked));
    const response = await incoming.promise;
    if (response.statusCode !== 200)
    {
      response.destroy();
      throw new Error(unavailable);
    }
    const bytes = await readSignedBytes(response);
    const text = bytes.toString();
    const receipt = gatewayUsageReceipt.parse(JSON.parse(text));
    if (receipt.id !== checked.id)
      throw new Error(unavailable);
  }

  return reportUsage;
}
