/** @file Define the private request that identifies a saved night without carrying fact text. */
import { z } from 'zod';

import { recordIdSchema } from '@opencrane/events-fields/ids';

/** Use this path only on Agent Gateway's private listener for the dispatcher. */
export const preparationPath = '/maintenance/prepare';

/** Reject extra fields so a caller cannot supply its own permissions, payer or allowance. */
export const preparationRequest = z.strictObject({
  scopeId: recordIdSchema,
  nightId: recordIdSchema,
});

/** Distinguish a lost result from a decision the dispatcher can acknowledge. */
export const PreparationOutcome = {
  /** The allowance was saved, with dispatch still disabled. */
  Prepared: 'prepared',
  /** A saved refusal needs no further delivery. */
  Refused: 'refused',
  /** Wait for qualification before starting any work. */
  Pending: 'pending',
  /** Ask the dispatcher to redeliver the saved event. */
  Unconfirmed: 'unknown',
} as const;
