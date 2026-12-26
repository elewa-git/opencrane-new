/** @file Bind spending reservations and dispatch records to the provider chosen for a turn. */

import { z } from 'zod';

import { budgetCallRetrySchema } from '@opencrane/events-budgets/roots';
import { centsSchema, digestSchema, id } from '@opencrane/events-fields';
import { optionalProviderTurnBindingSchema } from '@opencrane/events-models-providers/turn-binding';

const integer = z.int();
const generation = integer.nonnegative();

// Keep the paying group and assistant that the writer will charge for the call.
const reservedModelCallDataSchema = optionalProviderTurnBindingSchema.safeExtend({
  requestId: id.optional(),
  model: id,
  priceTableId: id,
  computerId: id,
  assistantId: id,
  requesterId: id,
  conversationId: id,
  generation: generation.optional(),
  turnId: id,
  threadId: id,
  payingGroupId: id.optional(),
  contextDigest: digestSchema,
});

const reservation = budgetCallRetrySchema.extend({
  reservationId: id,
  permitId: id,
  // Earlier events carried a hold in amountCents. New calls always record zero.
  amountCents: centsSchema,
  rootId: id.optional(),
  payingGroupId: id,
  assistantId: id,
  modelCall: reservedModelCallDataSchema.optional(),
});

/** Check the reservation and the optional model request that it covers. */
export const budgetReservedDataSchema = reservation.strict();

const dispatchedCall = reservedModelCallDataSchema.safeExtend({ payingGroupId: id });

/** Match a dispatch to the permitted call and the model request sent for payment. */
export const budgetCallDispatchAdmittedDataSchema = z.strictObject({
  callId: id,
  decisionId: id,
  bodyDigest: digestSchema,
  reservationId: id.optional(),
  rootId: id.optional(),
  modelCall: dispatchedCall,
});
