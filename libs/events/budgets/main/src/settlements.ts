/** @file Check expiry and settlement records when a budget reservation closes. */
import { z } from 'zod';

import { centsSchema, id } from '@opencrane/events-fields';
import { modelUsageSchema } from '@opencrane/events-models-usage';

/** Distinguish a confirmed cancellation from a call whose result was lost. */
export const SettlementOutcome = {
  /** The writer knows the request never reached the provider. */
  NotDispatched: 'not_dispatched',
  /** The writer cannot confirm the result and may receive a charge later. */
  Unknown: 'unknown',
} as const;

const expiration = z.object({ reservationId: id });

/** Identify a reservation that can no longer be used for a new dispatch. */
export const budgetReservationExpiredDataSchema = expiration.strict();

const outcome = z.enum([SettlementOutcome.NotDispatched, SettlementOutcome.Unknown]);
const receipt = z.object({
  reservationId: id,
  permitId: id,
  settledCents: centsSchema,
  usage: modelUsageSchema.optional(),
  outcome: outcome.optional(),
});
const settlement = receipt.strict();

/** Keep token counts off receipts that release a hold without a charge. */
function usageMatchesCharge(data: z.infer<typeof receipt>)
{
  return data.settledCents > 0 || !data.usage;
}

/** Refuse to charge for a request that was never sent. */
function costMatchesDispatch(data: z.infer<typeof receipt>)
{
  return data.outcome !== SettlementOutcome.NotDispatched || data.settledCents === 0;
}

const pricedReceipt = settlement.refine(
  usageMatchesCharge,
  'Only charged calls carry pricing evidence',
);

/** Check the final cost and any usage evidence for a charged call. */
export const budgetSettledDataSchema = pricedReceipt.refine(
  costMatchesDispatch,
  'Undispatched calls have no cost',
);
