/** @file Check the optional personal budget sent with a member’s chat context. */

import { z } from 'zod';

import { centsSchema } from '@opencrane/events-fields';

const text = z.string();
const perModel = z.strictObject({
  model: text.min(1),
  usedCents: centsSchema,
});

/** Read the private monthly summary without revealing other payers or reservations. */
export const memberBudgetSchema = z.strictObject({
  limitCents: centsSchema.nullable(),
  usedCents: centsSchema,
  leftCents: centsSchema.nullable(),
  resetAt: z.iso.datetime({ offset: true }),
  models: z.array(perModel),
});
