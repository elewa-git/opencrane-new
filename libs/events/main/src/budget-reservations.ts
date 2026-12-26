/** @file Bind spending reservations and dispatch records to the provider chosen for a turn. */
import { z } from 'zod';

import { budgetCallRetrySchema } from '@opencrane/events-budgets/roots';
import { centsSchema, digestSchema, id } from '@opencrane/events-fields';
import { optionalProviderTurnBindingSchema } from '@opencrane/events-models-providers/turn-binding';

// A single call identity binds later usage to the original paying group and assistant.
// Earlier events carried a hold in amountCents. New calls always record zero.
const reservedModelCallDataSchema = optionalProviderTurnBindingSchema.safeExtend({
  requestId: id.optional(), model: id, priceTableId: id,
  computerId: id, assistantId: id, requesterId: id, conversationId: id,
  generation: z.int().nonnegative().optional(),
  turnId: id, threadId: id, payingGroupId: id.optional(), contextDigest: digestSchema,
});
/** Check the reservation and the optional model request that it covers. */
export const budgetReservedDataSchema = budgetCallRetrySchema.extend({
  reservationId: id, permitId: id, amountCents: centsSchema, rootId: id.optional(),
  payingGroupId: id, assistantId: id, modelCall: reservedModelCallDataSchema.optional(),
}).strict();

/** Match a dispatch to the permitted call and the model request sent for payment. */
export const budgetCallDispatchAdmittedDataSchema = z.object({
  callId: id, decisionId: id, bodyDigest: digestSchema, reservationId: id.optional(),
  rootId: id.optional(),
  modelCall: reservedModelCallDataSchema.safeExtend({ payingGroupId: id }),
}).strict();
