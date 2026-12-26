/** @file Check the call behind each saved hold before applying its charge or outcome. */

import { z } from 'zod';
import { optionalProviderTurnBindingSchema } from '@opencrane/events-models-providers/turn-binding';
import { SettlementOutcome } from '@opencrane/events-budgets/settlements';
import { readEventFields } from '@opencrane/events-envelope/fields';
import type { EventInput } from '@opencrane/events-envelope/types';
import { centsSchema, id } from '@opencrane/events-fields';
import { modelUsageSchema } from '@opencrane/events-models-usage';

const text = z.string();
const optionalText = text.optional();
const integer = z.int();
const nonNegative = integer.nonnegative();

/** Keep either both parts of a saved provider choice or neither of them. */
export const callSchema = optionalProviderTurnBindingSchema.safeExtend({
  requestId: optionalText,
  model: text,
  priceTableId: id,
  computerId: text,
  assistantId: text,
  requesterId: text,
  generation: nonNegative.optional(),
  conversationId: text,
  turnId: text,
  threadId: text,
  payingGroupId: optionalText,
  contextDigest: text,
});

const managedDispatch = 1;
const dispatchGate = z.literal(managedDispatch);
const expired = z.literal(true);
const outcome = z.enum([SettlementOutcome.Unknown, SettlementOutcome.NotDispatched]);
const outcomeUnknown = z.boolean();

/** Store the original call and any later charge together during replay. */
export const reservationSchema = z.object({
  id: text,
  amountCents: centsSchema,
  time: text,
  rootId: optionalText,
  call: callSchema,
  dispatchGate: dispatchGate.optional(),
  retryDigest: optionalText,
  bodyDigest: optionalText,
  accessExpiresAt: nonNegative.optional(),
  expired: expired.optional(),
  outcome: outcome.optional(),
  usage: modelUsageSchema.optional(),
  settledCents: centsSchema.optional(),
  outcomeUnknown: outcomeUnknown.optional(),
});

const fields = reservationSchema.shape;
const managedCall = z.object({
  modelCall: callSchema,
  dispatchGate: fields.dispatchGate.catch(undefined),
});

/** Distinguish a checked managed call from an older reservation during replay. */
export function checkedManagedReservation<Payload>(event: EventInput<Payload>)
{
  const checked = readEventFields(event, managedCall);
  if (!checked.success)
    throw checked.error;
  const { modelCall, dispatchGate } = checked.data;
  return dispatchGate === managedDispatch && modelCall.providerId !== undefined &&
    modelCall.bindingSequence !== undefined && modelCall.requestId !== undefined &&
    modelCall.generation !== undefined;
}

// Older calls can omit the paying group. The reservation always takes precedence,
// including when a nested value disagrees or is unreadable.
const savedCall = callSchema.safeExtend({
  payingGroupId: callSchema.shape.payingGroupId.catch(undefined),
});
const savedReservation = z.object({
  reservationId: fields.id,
  amountCents: fields.amountCents,
  dispatchGate: fields.dispatchGate,
  rootId: fields.rootId,
  retryDigest: fields.retryDigest,
  bodyDigest: fields.bodyDigest,
  accessExpiresAt: fields.accessExpiresAt,
  modelCall: savedCall,
  payingGroupId: callSchema.shape.payingGroupId,
});

/** Restore the original call time, payer and retry references before applying later receipts. */
export function readReservation<Payload>(event: EventInput<Payload>)
{
  const checked = readEventFields(event, savedReservation);
  if (!checked.success)
    throw checked.error;
  const hold = checked.data;
  const call = { ...hold.modelCall, payingGroupId: hold.payingGroupId };
  return {
    id: hold.reservationId, time: event.time, amountCents: hold.amountCents,
    dispatchGate: hold.dispatchGate, rootId: hold.rootId, retryDigest: hold.retryDigest,
    bodyDigest: hold.bodyDigest, accessExpiresAt: hold.accessExpiresAt, call,
  };
}

const charge = z.object({
  settledCents: fields.settledCents.unwrap(),
  usage: fields.usage,
});
const reportedOutcome = reservationSchema.pick({ outcome: true });

/** Read the charge only after the matching reservation has been found. */
export function readCharge<Payload>(event: EventInput<Payload>)
{
  const checked = readEventFields(event, charge);
  if (!checked.success)
    throw checked.error;
  return checked.data;
}

/** Check the latest outcome independently after comparing the two charges. */
export function readOutcome<Payload>(event: EventInput<Payload>)
{
  const checked = readEventFields(event, reportedOutcome);
  if (!checked.success)
    throw checked.error;
  return checked.data.outcome;
}
