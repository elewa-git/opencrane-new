/** @file Limit dispatch checks to the recorded holds a call can use. */
import type { z } from 'zod';

import type { reservationSchema } from './reservation.ts';

/** Describe the part of the writer's budget needed to verify a single call. */
export type DispatchBudget = {
  /** Match the original call against these saved holds before the writer permits a send. */
  reservations: z.infer<typeof reservationSchema>[];
};
