/** @file Verify that the writer can use a saved hold for the exact call it is about to send. */
import { isDeepStrictEqual } from 'node:util';
import type { z } from 'zod';

import type { budgetCallDispatchAdmittedDataSchema }
  from '@opencrane/events-budgets-records/reservations';

import type { DispatchBudget } from './dispatch.types.ts';

/** Identify usage paid for by a personal plan outside the organisation budget. */
export const chatGptPlan = 'chatgpt-plan';

/** Identify sends that still need approval but place no hold on the silo budget. */
export const UnmeteredCall = {
  /** Test whether the organisation can reach a model provider. */
  ProviderCheck: 'provider-reachability',
  /** Open a permitted network connection from an agent's Computer. */
  ComputerEgress: 'computer-egress',
  /** Send a tool call for which no model cost is due. */
  Tool: 'mcp-zero-cost',
  /** Use the member's own plan. */
  PersonalPlan: chatGptPlan,
} as const;

const unmetered: readonly string[] = Object.values(UnmeteredCall);

/** Require a matching paid call unless this send belongs to a known unmetered service. */
export function requireDispatchReservation(state: DispatchBudget,
  input: z.infer<typeof budgetCallDispatchAdmittedDataSchema>)
{
  if (input.reservationId === undefined)
  {
    // Keep non-metered sends in the same queue so saved spending stops still refuse them.
    if (!unmetered.includes(input.modelCall.model))
    {
      throw new Error('Paid calls need a reservation');
    }
    return;
  }
  /** Match the recorded reservation before changing the money held for this call. */
  function matchesReservation(saved: DispatchBudget['reservations'][number])
  {
    return saved.id === input.reservationId;
  }
  const reservation = state.reservations.find(matchesReservation);
  if (!reservation || reservation.settledCents !== undefined || reservation.expired)
  {
    throw new Error('Reservation is no longer open');
  }
  if ((reservation.bodyDigest !== undefined && reservation.bodyDigest !== input.bodyDigest) ||
      reservation.rootId !== input.rootId ||
      !isDeepStrictEqual(reservation.call, input.modelCall) ||
      (reservation.call.requestId !== undefined && reservation.call.requestId !== input.callId))
  {
    throw new Error('Reservation binding changed');
  }
}
