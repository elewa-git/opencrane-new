import { z } from 'zod';
import { modelUsageSchema, optionalProviderTurnBindingSchema } from '@opencrane/events';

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
