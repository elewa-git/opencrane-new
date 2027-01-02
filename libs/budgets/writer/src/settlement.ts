/** @file Accept only a saved event reference and let the active writer determine the charge. */
import type { IncomingMessage, ServerResponse } from 'node:http';
import { z } from 'zod';

import { DecisionOutcome, DecisionRoute } from '@opencrane/events-decisions';
import { recordIdSchema } from '@opencrane/events-fields/ids';
import { DecisionAudit } from '@opencrane/models-decision-audit';
import { DecisionRefusal } from '@opencrane/protocol-gateway/refusal';
import { readBody } from '@opencrane/models-decision-request';
import { createLogger } from '@opencrane/observability';

import { SettlementPath, settlementReceipt, type SettlementWriter } from './settlement.types.ts';

const maximumReferenceLength = 300;
const text = z.string();
const reference = text.max(maximumReferenceLength);
const loss = z.strictObject({ subject: reference, eventId: reference });
const effect = z.strictObject({ permitId: recordIdSchema, eventId: reference });
/** Identify whether a failure occurred while applying an event or recording the refusal. */
const Failure = {
  /** Identify an unrecognised failure while saving the refusal. */
  Audit: 'AuditFailure',
  /** Label an unrecognised failure while applying a reference. */
  Settlement: 'SettlementFailure',
} as const;
const logger = createLogger('budget-settlement');

/** Preserve the existing audit record and safe reply when a reference cannot be applied. */
async function refuse(writer: SettlementWriter, response: ServerResponse)
{
  const audit = new DecisionAudit(writer.store, writer.silo, DecisionRoute.Model);
  const requestId = audit.requestId;
  try
  {
    await audit.record(DecisionOutcome.Deny, DecisionRefusal.Request);
  }
  catch (cause)
  {
    const errorName = cause instanceof Error ? cause.name : Failure.Audit;
    logger.warn({ requestId, errorName }, 'Could not record settlement refusal');
    response.writeHead(503);
    response.end(DecisionRefusal.AuditUnavailable);
    return;
  }
  response.setHeader(DecisionRefusal.RequestIdHeader, requestId);
  response.setHeader(DecisionRefusal.DecisionHeader, DecisionRefusal.Marker);
  response.writeHead(403);
  const body = { requestId, error: DecisionRefusal.Message };
  response.end(JSON.stringify(body));
}

/** Read a bounded, unambiguous body only for the two private settlement operations. */
async function reconcile(
  writer: SettlementWriter,
  request: IncomingMessage,
  response: ServerResponse,
): Promise<void>
{
  response.setHeader('content-type', 'application/json');
  const path = request.url;
  const recognised = path === SettlementPath.Effect || path === SettlementPath.Loss;
  if (request.method !== 'POST' || !recognised)
  {
    response.writeHead(404);
    response.end();
    return;
  }
  try
  {
    const body = await readBody(request);
    if (path === SettlementPath.Loss)
    {
      const { subject, eventId } = loss.parse(JSON.parse(body));
      await writer.computerLostRecorded(subject, eventId);
    }
    else
    {
      const { permitId, eventId } = effect.parse(JSON.parse(body));
      await writer.settleRecorded(permitId, eventId);
    }
    response.end(settlementReceipt);
  }
  catch (cause)
  {
    const errorName = cause instanceof Error ? cause.name : Failure.Settlement;
    logger.warn({ path, errorName }, 'Budget settlement refused');
    await refuse(writer, response);
  }
}

/** Bind the private handler to the writer that currently holds the silo lease. */
export function settlementReceiver(writer: SettlementWriter)
{
  /** Leave the worker waiting for a receipt until the write or its refusal is recorded. */
  function receive(request: IncomingMessage, response: ServerResponse): Promise<void>
  {
    return reconcile(writer, request, response);
  }
  return receive;
}
