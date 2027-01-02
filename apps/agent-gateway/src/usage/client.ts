/** @file Wait for the leased Budget writer to acknowledge one validated provider report. */

import {
  UsageIdentity, checkUsageWriter, usagePath, usageTls,
} from '@opencrane/budgets-commands/transport';
import type { BudgetCommandCredentials } from '@opencrane/budgets-commands/transport.types';
import { gatewayUsageReceipt, gatewayUsageReport } from '@opencrane/events-effects/gateway-usage';
import type { GatewayUsageReport } from '@opencrane/events-effects/types';
import { readSignedBytes } from '@opencrane/models-decision-request';

import { budgetRequest } from '../commands/budget-request.ts';

const unavailable = 'Usage receipt unavailable';

/** Bind a single reporter to its own client role with no retries or local writer fallback. */
export function usageClient(
  port: number, credentials: BudgetCommandCredentials, namespace?: string,
)
{
  const send = budgetRequest(port, namespace, unavailable);
  const tls = usageTls(credentials, UsageIdentity.Gateway);
  const connection = { ...tls, checkServerIdentity: checkUsageWriter };

  /** Leave the line pending on a lost reply, malformed receipt or different permit. */
  async function reportUsage(report: GatewayUsageReport)
  {
    const checked = gatewayUsageReport.parse(report);
    const submission = { path: usagePath, body: JSON.stringify(checked) } as const;
    const response = await send(connection, submission);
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
