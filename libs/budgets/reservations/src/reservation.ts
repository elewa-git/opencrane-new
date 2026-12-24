/** @file Check the call behind each saved hold before applying its charge or outcome. */

import { z } from 'zod';
import { optionalProviderTurnBindingSchema } from '@opencrane/events/turn-binding';
import { readEventFields } from '@opencrane/events-envelope/fields';
import type { EventInput } from '@opencrane/events-envelope/types';
import { modelUsageSchema } from '@opencrane/events-models-usage';

/** Keep either both parts of a saved provider choice or neither of them. */
export const callSchema = optionalProviderTurnBindingSchema.safeExtend({
  requestId: z.string().optional(), model: z.string(), priceTableId: z.string().min(1),
  computerId: z.string(), assistantId: z.string(), requesterId: z.string(),
  generation: z.int().nonnegative().optional(),
  conversationId: z.string(), turnId: z.string(), threadId: z.string(),
  payingGroupId: z.string().optional(), contextDigest: z.string(),
});

/** Store the original call and any later charge together during replay. */
export const reservationSchema = z.object({ id: z.string(), amountCents: z.int().nonnegative(), time: z.string(),
  rootId: z.string().optional(), call: callSchema, dispatchGate: z.literal(1).optional(),
  retryDigest: z.string().optional(), bodyDigest: z.string().optional(),
  accessExpiresAt: z.int().nonnegative().optional(),
  expired: z.literal(true).optional(), outcome: z.enum(['unknown', 'not_dispatched']).optional(),
  usage: modelUsageSchema.optional(),
  settledCents: z.int().nonnegative().optional(), outcomeUnknown: z.boolean().optional() });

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
  return dispatchGate === 1 && modelCall.providerId !== undefined &&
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
