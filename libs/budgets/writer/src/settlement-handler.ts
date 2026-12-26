/** @file Notify the budget writer when a saved event can change a charge. */
import type { IncomingMessage } from 'node:http';
import { request } from 'node:https';

import {
  budgetCommandHost, budgetServiceName, checkSettlementWriter, SettlementIdentity, settlementTls,
} from '@opencrane/budgets-commands/transport';
import type { BudgetCommandCredentials } from '@opencrane/budgets-commands/transport.types';
import { computerLost } from '@opencrane/events-computers/lifecycle';
import { effectObservedDataSchema } from '@opencrane/events-effects';
import { readEventFields } from '@opencrane/events-envelope/fields';
import type { EventEnvelope } from '@opencrane/events-envelope/types';
import { registerHandler } from '@opencrane/handlers/registration';
import { readSignedBytes } from '@opencrane/models-decision-request';

import { SettlementPath, settlementReceipt, settlementTimeoutMs } from './settlement.types.ts';

const maximumPort = 65_535;
const unavailable = 'Budget settlement unavailable';
const headers = { 'content-type': 'application/json' };

// The queue has already checked the event type. A computer loss has no permit.
const permit = effectObservedDataSchema.pick({ permitId: true });
const optionalPermit = permit.partial();
const reference = optionalPermit.strip();

/** Forward only the reference. The budget writer reads the charge from the saved event. */
function settlementRequest(event: EventEnvelope)
{
  const fields = readEventFields(event, reference);
  if (!fields.success)
    throw fields.error;
  if (event.type === computerLost)
  {
    const body = { subject: event.subject, eventId: event.id };
    return { path: SettlementPath.Loss, body };
  }
  const body = { permitId: fields.data.permitId, eventId: event.id };
  return { path: SettlementPath.Effect, body };
}

type Reference = ReturnType<typeof settlementRequest>;

/** Use the same queue entry, saved fields and deadline for both transports. */
function registration(send: (reference: Reference, signal: AbortSignal) => Promise<void>)
{
  /** Return a receipt only after the active writer has processed the event reference. */
  async function deliver(event: EventEnvelope)
  {
    const reference = settlementRequest(event);
    const signal = AbortSignal.timeout(settlementTimeoutMs);
    await send(reference, signal);
  }

  return registerHandler('settle-budget', deliver);
}

/** Keep the local handler on its existing URL until the independent writer owns settlement. */
export function settlementHandler(budgetUrl: string)
{
  /** Preserve the installed handler's success and retry decisions. */
  async function settleBudget({ path, body }: Reference, signal: AbortSignal)
  {
    const options = { method: 'POST', headers, body: JSON.stringify(body), signal };
    const response = await fetch(`${budgetUrl}${path}`, options);
    if (!response.ok)
      throw new Error(unavailable);
  }

  return registration(settleBudget);
}

/** Deliver a saved event over mutual TLS. Only the queue may retry a lost receipt. */
export function privateSettlementHandler(
  port: number, credentials: BudgetCommandCredentials, namespace?: string,
)
{
  if (!Number.isInteger(port) || port < 1 || port > maximumPort)
    throw new Error(unavailable);
  const host = namespace === undefined ? budgetCommandHost : budgetServiceName(namespace);
  const tls = settlementTls(credentials, SettlementIdentity.Dispatcher);

  /** Reject a redirect, a partial acknowledgement or a receipt from another service. */
  async function settleBudget({ path, body }: Reference, signal: AbortSignal)
  {
    const options = {
      ...tls, checkServerIdentity: checkSettlementWriter, host, port, signal, headers,
      method: 'POST', path, agent: false as const,
    };
    const reply = Promise.withResolvers<IncomingMessage>();
    const outgoing = request(options, reply.resolve);
    outgoing.once('error', reply.reject);
    outgoing.end(JSON.stringify(body));
    const response = await reply.promise;
    if (response.statusCode !== 200)
    {
      response.destroy();
      throw new Error(unavailable);
    }
    const bytes = await readSignedBytes(response);
    if (bytes.toString() !== settlementReceipt)
      throw new Error(unavailable);
  }

  return registration(settleBudget);
}
