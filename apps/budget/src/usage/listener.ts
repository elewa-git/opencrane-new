/** @file Accept provider evidence only through the usage role while the writer holds the lease. */

import type { IncomingMessage, ServerResponse } from 'node:http';
import { TLSSocket } from 'node:tls';

import {
  UsageIdentity, usageGateway, usagePath, usageTls,
} from '@opencrane/budgets-commands/transport';
import type { BudgetCommandCredentials } from '@opencrane/budgets-commands/transport.types';
import {
  deliverGatewayUsage, gatewayUsageReport,
} from '@opencrane/events-effects/gateway-usage';
import type { GatewayUsageWriter } from '@opencrane/models/gateway-types';
import { readSignedBytes } from '@opencrane/models-decision-request';
import { createLogger } from '@opencrane/observability';
import type { Db } from '@opencrane/projections/db';

import { checkLease } from '../command/lease.ts';
import { startBudgetListener } from '../command/listener.ts';

const logger = createLogger('budget-usage');

/** Reject ambiguous bytes and extra fields before contacting the writer. */
async function readReport(request: IncomingMessage)
{
  try
  {
    const bytes = await readSignedBytes(request);
    const text = bytes.toString();
    return gatewayUsageReport.parse(JSON.parse(text));
  }
  catch (cause)
  {
    const errorName = cause instanceof Error ? cause.name : Error.name;
    const details = { errorName };
    logger.warn(details, 'Invalid provider usage report');
    return undefined;
  }
}

/** Use the supplied lease and the same permit checks as reports from the local reader. */
export async function startPrivateUsage(
  writer: Pick<GatewayUsageWriter, 'effect' | 'uncertain'>, locked: Db, port: number,
  credentials: BudgetCommandCredentials, namespace?: string,
)
{
  const tls = usageTls(credentials, UsageIdentity.Writer, namespace);
  await checkLease(locked);

  /** Acknowledge only the permit on this connection after the queued operation succeeds. */
  async function receive(request: IncomingMessage, response: ServerResponse)
  {
    if (!(request.socket instanceof TLSSocket) || !usageGateway(request.socket))
    {
      request.destroy();
      return;
    }
    if (request.method !== 'POST' || request.url !== usagePath)
    {
      response.writeHead(404);
      response.end();
      return;
    }
    const report = await readReport(request);
    if (!report)
    {
      response.writeHead(400);
      response.end();
      return;
    }
    await checkLease(locked);
    await deliverGatewayUsage(writer, report);
    const receipt = { id: report.id };
    response.setHeader('content-type', 'application/json');
    response.end(JSON.stringify(receipt));
  }

  return startBudgetListener(port, tls, receive);
}
