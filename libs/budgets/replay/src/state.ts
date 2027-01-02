/** @file Apply budget events in order so recovery and live spending use the same limits. */
import { z } from 'zod';

import {
  readCharge, readOutcome, readReservation, reservationSchema,
} from '@opencrane/budgets-reservations';
import { budgetCallDispatchAdmittedDataSchema }
  from '@opencrane/events-budgets-records/reservations';
import { readEventFields } from '@opencrane/events-envelope/fields';
import type { EventInput } from '@opencrane/events-envelope/types';
import {
  budgetRootAllowanceSetDataSchema, budgetRootStoppedDataSchema,
} from '@opencrane/events-budgets/roots';
import { budgetEventPrefix, BudgetEventType } from '@opencrane/events-fields/budget';

import { stateSchema } from './snapshot.ts';
import type { BudgetState } from './state.types.ts';
import { receiptUnits, settledUnits } from './totals.ts';
import { applyCeiling, applyStopConfiguration } from './limit-changes.logic.ts';
import { applyExhaustion } from './recorded-stops.logic.ts';

/** Reject a model request when the original hold can no longer cover it. */
export class ModelRequestRefused extends Error
{
}

const maintenanceAllowanceCents = 100;

const outcome = reservationSchema.shape.outcome.unwrap();
const outcomes = outcome.enum;
const reservationKey = z.object({ reservationId: reservationSchema.shape.id.optional() });
const period = z.object({ periodStart: stateSchema.shape.periodStart.unwrap() });

/** Match a receipt or expiry to its original hold before checking any amount. */
function requiredReservation(state: BudgetState, id: string | undefined)
{
  /** Compare the saved id without converting malformed references to strings. */
  function matches(reservation: BudgetState['reservations'][number])
  {
    return reservation.id === id;
  }
  const reservation = state.reservations.find(matches);
  if (!reservation)
    throw new Error('Unknown reservation');
  return reservation;
}

/** Apply the same spending rules in order during recovery and live processing. */
export function applyBudget<Payload>(
  state: BudgetState,
  event: EventInput<Payload>,
  sequence = state.sequence,
): void
{
  if (!event.type.startsWith(budgetEventPrefix))
    return;
  state.sequence = sequence;
  // Check the outer record at the original position, even for older budget event types.
  const reservationId = readEventFields(event, reservationKey).data?.reservationId;
  applyRoot(state, event, sequence);
  if (event.type === BudgetEventType.CeilingSet)
  {
    const settings = applyStopConfiguration(state, event);
    applyCeiling(state, event, settings);
  }
  else if (event.type === BudgetEventType.Exhausted)
    applyExhaustion(state, event);
  else if (event.type === BudgetEventType.PeriodStarted)
  {
    const value = readEventFields(event, period);
    if (!value.success)
      throw value.error;
    state.periodStart = value.data.periodStart;
  }
  else if (event.type === BudgetEventType.Reserved)
    state.reservations.push(readReservation(event));
  else if (event.type === BudgetEventType.ReservationExpired)
  {
    // A late usage report can still settle this call after its send permission expires.
    const reservation = requiredReservation(state, reservationId);
    reservation.expired = true;
  }
  else if (event.type === BudgetEventType.CallDispatchAdmitted)
    state.dispatches.push(budgetCallDispatchAdmittedDataSchema.parse(event.data));
  else if (event.type === BudgetEventType.Settled)
    applySettlement(requiredReservation(state, reservationId), event);
}

/**
 * Keep the larger exact charge when reports disagree, and update the outcome even when the amount
 * stays the same.
 */
function applySettlement<Payload>(
  reservation: BudgetState['reservations'][number],
  event: EventInput<Payload>,
)
{
  const { settledCents, usage } = readCharge(event);
  if (receiptUnits(reservation.call, settledCents, usage) >= settledUnits(reservation))
  {
    reservation.settledCents = settledCents;
    reservation.usage = usage;
  }
  reservation.outcome = readOutcome(event);
  reservation.outcomeUnknown = reservation.outcome === outcomes.unknown;
}

/** Restore the original spending allowance and the first recorded stop for this work. */
function applyRoot<Payload>(state: BudgetState, event: EventInput<Payload>, sequence: number)
{
  if (event.type === BudgetEventType.RootAllowanceSet)
  {
    const allowance = budgetRootAllowanceSetDataSchema.parse(event.data);
    if (allowance.maintenance && allowance.allowanceCents !== maintenanceAllowanceCents)
    {
      throw new Error('Invalid maintenance allowance');
    }
    const root = { ...allowance, position: sequence };
    state.roots.push(root);
  }
  else if (event.type === BudgetEventType.RootStopped)
  {
    const stop = budgetRootStoppedDataSchema.parse(event.data);
    /** Apply a stop only to the allowance named by the event. */
    function matches(root: BudgetState['roots'][number])
    {
      return root.rootId === stop.rootId;
    }
    const root = state.roots.find(matches);
    if (!root)
      throw new Error('Unknown root');
    root.stop ??= stop;
  }
}
