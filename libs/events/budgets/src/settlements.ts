/** @file Check expiry and settlement records when a budget reservation closes. */
import { z } from 'zod';

import { centsSchema, id } from '@opencrane/events-fields';
import { modelUsageSchema } from '@opencrane/events-models-usage';

/** Identify a reservation that can no longer be used for a new dispatch. */
export const budgetReservationExpiredDataSchema = z.object({ reservationId: id }).strict();

/** Check the final cost and any usage evidence for a charged call. */
export const budgetSettledDataSchema = z
  .object({ reservationId: id, permitId: id, settledCents: centsSchema,
    usage: modelUsageSchema.optional(),
    outcome: z.enum(['not_dispatched', 'unknown']).optional() })
  .strict()
  .refine(data => data.settledCents > 0 || !data.usage, 'Only charged calls carry pricing evidence')
  .refine(data => data.outcome !== 'not_dispatched' || data.settledCents === 0, 'Undispatched calls have no cost');
