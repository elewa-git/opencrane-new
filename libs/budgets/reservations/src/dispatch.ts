/** @file Verify that the writer can use a saved hold for the exact call it is about to send. */
import { isDeepStrictEqual } from 'node:util';
import type { z } from 'zod';

import type { budgetCallDispatchAdmittedDataSchema } from '@opencrane/events/budget-reservations';

import type { DispatchBudget } from './dispatch.types.ts';

/** Identify usage paid for by a personal plan outside the organisation budget. */
export const chatGptPlan = 'chatgpt-plan';

/** Require a matching paid call unless this send belongs to a known unmetered service. */
export function requireDispatchReservation(state: DispatchBudget,
  input: z.infer<typeof budgetCallDispatchAdmittedDataSchema>) {
  if (input.reservationId === undefined) {
    // Keep non-metered sends in the same queue so saved spending stops still refuse them.
    const unmetered = ['provider-reachability', 'computer-egress', 'mcp-zero-cost', chatGptPlan];
    if (!unmetered.includes(input.modelCall.model)) {
      throw new Error('Paid calls need a reservation');
    }
    return;
  }
  /** Match the recorded reservation before changing the money held for this call. */
  function matchesReservation(saved: DispatchBudget['reservations'][number]) {
    return saved.id === input.reservationId;
  }
  const reservation = state.reservations.find(matchesReservation);
  if (!reservation || reservation.settledCents !== undefined || reservation.expired) {
    throw new Error('Reservation is no longer open');
  }
  if ((reservation.bodyDigest !== undefined && reservation.bodyDigest !== input.bodyDigest) ||
      reservation.rootId !== input.rootId ||
      !isDeepStrictEqual(reservation.call, input.modelCall) ||
      (reservation.call.requestId !== undefined && reservation.call.requestId !== input.callId)) {
    throw new Error('Reservation binding changed');
  }
}
