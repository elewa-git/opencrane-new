/** @file Notify the budget writer when a saved event can change a charge. */
import { computerLost } from '@opencrane/events-computers/lifecycle';
import { effectObservedDataSchema } from '@opencrane/events-effects';
import { readEventFields } from '@opencrane/events-envelope/fields';
import type { EventEnvelope } from '@opencrane/events-envelope/types';
import { registerHandler } from '@opencrane/handlers/registration';

import { SettlementPath } from './settlement.types.ts';

const settlementTimeoutMs = 10_000;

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

/** Register the reaction that reconciles a charge when the supporting evidence changes. */
export function settlementHandler(budgetUrl: string)
{
  /** Send the saved event ID so the writer can recognise a repeated job. */
  async function settleBudget(event: EventEnvelope)
  {
    const { path, body } = settlementRequest(event);
    const request = { method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body), signal: AbortSignal.timeout(settlementTimeoutMs) };
    const response = await fetch(`${budgetUrl}${path}`, request);
    if (!response.ok)
      throw new Error('Budget settlement unavailable');
  }
  return registerHandler('settle-budget', settleBudget);
}
