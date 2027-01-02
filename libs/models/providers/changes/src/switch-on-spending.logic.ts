/**
 * @file
 * Find money that is still held or may still be charged.
 *
 * A call with an unknown result keeps its hold open, so switch-on waits until it is settled.
 */
import { ProviderEventType } from '@opencrane/events-models-providers/choices';
import { BudgetEventType } from '@opencrane/events-fields/budget';
import { UnmeteredCall } from '@opencrane/budgets-reservations/dispatch';
import {
  budgetCallDispatchAdmittedDataSchema,
  budgetReservedDataSchema,
} from '@opencrane/events-budgets-records/reservations';
import { budgetSettledDataSchema } from '@opencrane/events-budgets/settlements';
import { parseEventByType } from '@opencrane/events/parse';
import type { SummaryKind } from '@opencrane/event-store-reads-summary';
import type { StoredEvent } from '@opencrane/event-store/contract';
import { ProviderRefused } from '@opencrane/models-providers-registry';

import type { Budget } from './models/switch-on.model.ts';

// An unknown result leaves a possible charge against the reservation.
const settlementOutcomes = budgetSettledDataSchema.shape.outcome.unwrap().enum;

/** Start the spending check without assuming any reservation is settled. */
function emptyBudget(): Budget {
  return { ids: new Set(), reservations: new Set(), dispatches: new Set() };
}

/** Track switch-on, outstanding reservations and dispatches through settlement. */
function addBudget(summary: Budget, row: StoredEvent)
{
  if (row.event.commandId)
    summary.ids.add(row.event.commandId);
  if (row.event.type === ProviderEventType.ManagedCallsEnabled)
    summary.marker = row;
  const parsed = parseEventByType(row.event);
  if (!parsed.success)
    throw new Error('Invalid spending event');
  const event = parsed.event;
  if (event.type === BudgetEventType.Reserved)
  {
    const hold = budgetReservedDataSchema.parse(event.data);
    summary.reservations.add(hold.reservationId);
  }
  if (event.type === BudgetEventType.CallDispatchAdmitted)
  {
    const dispatch = budgetCallDispatchAdmittedDataSchema.parse(event.data);
    // Keep free reachability admissions for access and single-use checks, not spending.
    if (dispatch.reservationId === undefined &&
        dispatch.modelCall.model === UnmeteredCall.ProviderCheck)
      return;
    summary.dispatches.add(dispatch.reservationId ?? dispatch.callId);
  }
  // Keep expired holds and unknown outcomes open even after their computer or turn ends.
  if (event.type === BudgetEventType.Settled)
  {
    const { reservationId, outcome } = budgetSettledDataSchema.parse(event.data);
    if (outcome === settlementOutcomes.unknown)
    {
      summary.reservations.add(reservationId);
    }
    else
    {
      summary.reservations.delete(reservationId);
      summary.dispatches.delete(reservationId);
    }
  }
}

/** Read the spending history once and add only later changes. */
export const budget: SummaryKind<Budget> = {
  name: 'provider-switch-budget', keep: 4, empty: emptyBudget, add: addBudget,
};

/** Refuse switch-on while a charge could still arrive. */
export function requireSettledSpending(openSpending: boolean)
{
  if (openSpending) {
    throw new ProviderRefused();
  }
}

/** Select the saved switch-on marker for a status read. */
export function takeMarker(summary: Budget)
{
  return structuredClone(summary.marker);
}
