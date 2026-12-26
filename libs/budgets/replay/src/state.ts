/** @file Apply budget events in order so recovery and the active writer calculate the same limits. */
import { z } from 'zod';

import {
  readCharge, readOutcome, readReservation, reservationSchema,
} from '@opencrane/budgets-reservations';
import { budgetCallDispatchAdmittedDataSchema }
  from '@opencrane/events-budgets-records/reservations';
import { readEventFields } from '@opencrane/events-envelope/fields';
import type { EventEnvelope, EventInput } from '@opencrane/events-envelope/types';
import {
  BudgetPeriod, BudgetStopCause, budgetExhaustedDataSchema, budgetStopReasonSchema,
} from '@opencrane/events-budgets/limits';
import {
  budgetRootAllowanceSetDataSchema, budgetRootStoppedDataSchema,
} from '@opencrane/events-budgets/roots';
import { budgetEventPrefix, BudgetEventType, BudgetScope } from '@opencrane/events-fields/budget';

import { ceilingsSchema, stateSchema } from './snapshot.ts';
import type { BudgetState, ModelCall } from './state.types.ts';
import {
  periodUsage, receiptUnits, safeTotal, settledUnits, utcPeriods, wholeCents,
} from './totals.ts';

/** Reject a model request when the original hold can no longer cover it. */
export class ModelRequestRefused extends Error
{
}

const maintenanceAllowanceCents = 100;
const missingStop = 'Unknown budget stop';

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
const organisationPeriods = [BudgetPeriod.Month, BudgetPeriod.Day];
const payerPeriods = [BudgetPeriod.Month];

const monthlySetting = z.object({
  scope: z.string(),
  scopeId: ceilingsSchema.element.shape.scopeId.optional(),
  ceilingCents: stateSchema.shape.ceilingCents.optional(),
});
const dailySetting = z.object({ dailyCeilingCents: stateSchema.shape.dailyCeilingCents.optional() });
const defaultPayer = stateSchema.pick({ defaultPayingGroupId: true });

/** Keep separate spending limits for the silo, each paying group and each assistant. */
function applyCeiling<Payload>(state: BudgetState, event: EventInput<Payload>,
  settings: ReturnType<typeof applyStopConfiguration>)
{
  const ceilingCents = stateSchema.shape.ceilingCents.parse(settings.ceilingCents);
  if (settings.scope === BudgetScope.Organisation)
  {
    state.ceilingCents = ceilingCents;
    if (settings.dailyCeilingCents !== undefined)
      state.dailyCeilingCents = settings.dailyCeilingCents;
    const payer = readEventFields(event, defaultPayer);
    if (!payer.success)
      throw payer.error;
    if (payer.data.defaultPayingGroupId !== undefined)
      state.defaultPayingGroupId = payer.data.defaultPayingGroupId;
    return;
  }
  const scope = ceilingsSchema.element.shape.scope.parse(settings.scope);
  const scopeId = ceilingsSchema.element.shape.scopeId.parse(settings.scopeId);
  /** Retain limits that belong to a different assistant or group. */
  function otherScope(limit: BudgetState['ceilings'][number])
  {
    return limit.scope !== scope || limit.scopeId !== scopeId;
  }
  state.ceilings = state.ceilings.filter(otherScope);
  state.ceilings.push({ scope, scopeId, ceilingCents });
}

type StopReason = z.infer<typeof budgetStopReasonSchema>;
/** Apply a group or assistant limit only to work it covers. */
export function matchesScope(reason: StopReason, call: BudgetPayer)
{
  if (reason.scope === BudgetScope.Organisation)
  {
    return true;
  }
  if (reason.scope === BudgetScope.PayingGroup)
  {
    return reason.scopeId === call.payingGroupId;
  }
  return reason.scopeId === call.assistantId;
}

/** Name the kind of limit without disclosing another payer’s spending. */
function capMessage(reason: StopReason): string
{
  if (reason.scope === BudgetScope.Organisation)
  {
    return `Silo spending cap reached (${reason.kind})`;
  }
  if (reason.scope === BudgetScope.PayingGroup)
  {
    return 'Paying group spending cap reached';
  }
  return 'Assistant spending cap reached';
}

/** Explain only the limits that affected this call. */
export function budgetStopMessage(state: BudgetState, call: ModelCall, stopId: string): string
{
  /** Look up the original stop before using its reasons. */
  function matchesStop(stop: BudgetState['stops'][number])
  {
    return stop.id === stopId;
  }
  const stop = state.stops.find(matchesStop);
  if (!stop)
  {
    throw new Error(missingStop);
  }
  const messages: string[] = [];
  // Keep the saved cause after recovery, but omit caps belonging to other work.
  for (const reason of stop.reasons)
  {
    if (matchesScope(reason, call))
    {
      messages.push(capMessage(reason));
    }
  }
  return messages.join('; ') +
    '; ask an Owner or Admin or wait for the next UTC budget period';
}

/** Keep daily and monthly limits for the same payer separate. */
function sameLimit(left: StopReason, right: StopReason)
{
  if (left.scope !== right.scope || left.kind !== right.kind)
  {
    return false;
  }
  if (left.scope === BudgetScope.Organisation || right.scope === BudgetScope.Organisation)
  {
    return true;
  }
  return left.scopeId === right.scopeId;
}

/** Compute the start and next reset from the UTC day or month of the event. */
function periodDates(kind: StopReason['kind'], now: Date)
{
  const reset = new Date(now);
  const { day, month } = utcPeriods(now);
  let periodStart: string;
  if (kind === BudgetPeriod.Day)
  {
    periodStart = `${day}T00:00:00.000Z`;
    reset.setUTCDate(reset.getUTCDate() + 1);
  }
  else
  {
    periodStart = `${month}-01T00:00:00.000Z`;
    reset.setUTCDate(1);
    reset.setUTCMonth(reset.getUTCMonth() + 1);
  }
  reset.setUTCHours(0, 0, 0, 0);
  return { periodStart, resetAt: reset.toISOString() };
}

/** Record the period and whole cents that count towards a stop, excluding unreported calls. */
function reasonTotals(state: BudgetState, limit: StopReason, now: Date): StopReason
{
  const scope = limit.scope === BudgetScope.Organisation ? undefined : limit;
  const usage = periodUsage(state, now, scope);
  const units = limit.kind === BudgetPeriod.Day ? usage.today : usage.monthly;
  return { ...limit, ...periodDates(limit.kind, now), settledCents: wholeCents(units),
    reservedCents: 0, attemptedBoundCents: 0 };
}

/** Keep the original stop for a turn even when the event is seen again. */
function stopWork(state: BudgetState, work: Pick<ModelCall, 'conversationId' | 'turnId'>,
  stopId: string)
{
  /** Identify the same turn within its conversation. */
  function matchesWork(saved: BudgetState['stoppedWork'][number])
  {
    return saved.conversationId === work.conversationId && saved.turnId === work.turnId;
  }
  if (!state.stoppedWork.some(matchesWork))
  {
    state.stoppedWork.push({ conversationId: work.conversationId, turnId: work.turnId, stopId });
  }
}

/**
 * Keep a refusal caused by usage on the affected request so other replies can finish. Apply
 * administrative stops to matching work.
 */
function recordStop(state: BudgetState, event: Pick<EventEnvelope, 'id'>, reasons: StopReason[])
{
  state.stops.push({ id: event.id, position: state.sequence, reasons });
  // A metered refusal belongs to the next paid request. Other replies can still finish.
  /** Distinguish a refusal of the next call from a stop affecting current work. */
  function refusesNextCall(reason: StopReason)
  {
    return reason.reason === BudgetStopCause.LimitReached;
  }
  if (reasons.every(refusesNextCall))
    return;
  for (const reservation of state.reservations)
  {
    for (const reason of reasons)
    {
      if (estimatedStop(reason) && reservation.amountCents === 0)
        continue;
      if (matchesScope(reason, reservation.call))
      {
        stopWork(state, reservation.call, event.id);
        break;
      }
    }
  }
}

/**
 * Reconstruct older stops that included outstanding holds so saved refusals can still refer to
 * their original settings.
 */
function legacyCeilingStop(state: BudgetState, reason: StopReason): StopReason | undefined
{
  let held = 0n;
  for (const reservation of state.reservations)
  {
    const unsettled = reservation.settledCents === undefined || reservation.outcomeUnknown;
    if (reservation.amountCents && unsettled && matchesScope(reason, reservation.call))
      held += BigInt(reservation.amountCents);
  }
  if (held + BigInt(reason.settledCents) < BigInt(reason.ceilingCents))
    return;
  return { ...reason, reason: BudgetStopCause.CeilingLowered, reservedCents: safeTotal(held) };
}

/** Identify older refusals based on expected cost so replay cannot apply them to new calls. */
function estimatedStop(reason: StopReason)
{
  return reason.reason === BudgetStopCause.BoundRefused || (reason.reason === BudgetStopCause.CeilingLowered &&
    reason.reservedCents > 0 && reason.settledCents < reason.ceilingCents);
}

/**
 * Check whether a new or reduced limit stops existing work using spending at the time of the
 * change.
 */
function configurationStop(state: BudgetState, limit: StopReason, prior: StopReason | undefined,
  now: Date): StopReason | undefined
{
  // A first scoped ceiling lowers the previous unlimited allowance.
  if (prior && limit.ceilingCents >= prior.ceilingCents)
    return;
  const reason = reasonTotals(state, limit, now);
  if (reason.settledCents < limit.ceilingCents)
    return legacyCeilingStop(state, reason);
  if (limit.ceilingCents === 0)
    reason.reason = BudgetStopCause.ZeroCeiling;
  else
    reason.reason = BudgetStopCause.CeilingLowered;
  return reason;
}

/**
 * Update limits from a settings change. Preserve unchanged limits’ identifiers so editing one
 * limit cannot clear another stop.
 */
function applyStopConfiguration<Payload>(state: BudgetState, event: EventInput<Payload>)
{
  const monthly = readEventFields(event, monthlySetting);
  if (!monthly.success)
    throw monthly.error;
  const payload = monthly.data;
  const now = new Date(event.time);
  const reasons: StopReason[] = [];
  const kinds = payload.scope === BudgetScope.Organisation ? organisationPeriods : payerPeriods;
  let dailyCeilingCents: number | undefined;
  for (const kind of kinds)
  {
    let value = payload.ceilingCents;
    if (kind === BudgetPeriod.Day)
    {
      const daily = readEventFields(event, dailySetting);
      if (!daily.success)
        throw daily.error;
      dailyCeilingCents = daily.data.dailyCeilingCents;
      value = dailyCeilingCents;
    }
    if (value === undefined)
    {
      /** Keep an existing daily limit when an older setting omits it. */
      function isDaily(limit: StopReason)
      {
        return limit.scope === BudgetScope.Organisation && limit.kind === BudgetPeriod.Day;
      }
      if (state.limits.some(isDaily))
      {
        continue;
      }
      // Keep the original zero daily limit when older initial settings omit it.
      value = state.dailyCeilingCents;
    }
    const candidateData = {
      scope: payload.scope,
      ...(payload.scopeId === undefined ? {} : { scopeId: payload.scopeId }),
      kind,
      reason: BudgetStopCause.LimitReached,
      ...periodDates(kind, now),
      ceilingCents: value,
      settledCents: 0,
      reservedCents: 0,
      attemptedBoundCents: 0,
      configurationId: event.id,
    };
    const candidate = budgetStopReasonSchema.parse(candidateData);
    /** Find the last configuration of this limit before applying a change. */
    function isLimit(limit: StopReason)
    {
      return sameLimit(limit, candidate);
    }
    const prior = state.limits.find(isLimit);
    // Keep an unchanged ceiling's reference so another edit cannot act as Resume.
    if (prior?.ceilingCents === candidate.ceilingCents)
    {
      continue;
    }
    /** Preserve the limits for other periods and payers. */
    function otherLimit(limit: StopReason)
    {
      return !isLimit(limit);
    }
    state.limits = state.limits.filter(otherLimit);
    state.limits.push(candidate);
    const reason = configurationStop(state, candidate, prior, now);
    if (reason)
      reasons.push(reason);
  }
  if (reasons.length)
    recordStop(state, event, reasons);
  return { ...payload, dailyCeilingCents };
}

/** Replay earlier limits as well as explicit stop reasons and references. */
function applyExhaustion<Payload>(state: BudgetState, event: EventInput<Payload>)
{
  const payload = budgetExhaustedDataSchema.parse(event.data);
  if ('stopId' in payload)
  {
    const stopId = payload.stopId;
    /** Look up the original stop before using its reasons. */
    function matchesStop(stop: BudgetState['stops'][number])
    {
      return stop.id === stopId;
    }
    if (!state.stops.some(matchesStop))
    {
      throw new Error(missingStop);
    }
    stopWork(state, payload.work, stopId);
    return;
  }
  let reasons: StopReason[];
  if ('reasons' in payload)
  {
    reasons = payload.reasons;
  }
  else
  {
    reasons = [];
    for (const limit of state.limits)
    {
      if (limit.scope !== payload.scope)
      {
        continue;
      }
      if (limit.scope !== BudgetScope.Organisation && 'scopeId' in payload && limit.scopeId !== payload.scopeId)
      {
        continue;
      }
      const reason = reasonTotals(state, limit, new Date(event.time));
      reason.reason = BudgetStopCause.LegacyExhaustion;
      reasons.push(reason);
    }
  }
  recordStop(state, event, reasons);
  if ('work' in payload && payload.work)
  {
    stopWork(state, payload.work, event.id);
  }
}

type BudgetWork = Pick<ModelCall, 'conversationId' | 'turnId' | 'assistantId' | 'payingGroupId'>;
/** Keep a stopped turn closed even after its wider spending limit resets. */
export function budgetStopId(state: BudgetState, call: BudgetWork, now: Date,
  admittedAt?: number): string | undefined
{
  for (const work of state.stoppedWork)
  {
    if (work.conversationId === call.conversationId && work.turnId === call.turnId)
    {
      return work.stopId;
    }
  }
  return scopeStopId(state, call, now, admittedAt);
}

type BudgetPayer = Pick<ModelCall, 'assistantId' | 'payingGroupId'>;
/**
 * Decide whether a stop applies to this caller. A refusal on another turn must allow a reply
 * already in progress to finish.
 */
function blocksScope(reason: StopReason, call: BudgetPayer, admittedAt?: number)
{
  if (estimatedStop(reason) || !matchesScope(reason, call))
    return false;
  // Paid sends recheck actual usage separately. A refusal on another turn
  // must not cancel a reply that was already in progress.
  return admittedAt === undefined || reason.reason !== BudgetStopCause.LimitReached;
}

/**
 * Find a stop that still applies to the payer or assistant. Zero limits remain in force across
 * period resets.
 */
export function scopeStopId(state: BudgetState, call: BudgetPayer, now: Date, admittedAt?: number)
{
  // Keep zero ceilings binding after their first period resets.
  for (const limit of state.limits)
  {
    if (matchesScope(limit, call) && limit.ceilingCents === 0)
    {
      return limit.configurationId;
    }
  }
  for (const stop of state.stops)
  {
    for (const reason of stop.reasons)
    {
      if (!blocksScope(reason, call, admittedAt))
        continue;
      // Keep a saved turn stopped even after its limit recovers, without a money hold.
      if (admittedAt !== undefined && stop.position > admittedAt)
        return stop.id;
      if (now.toISOString() >= reason.resetAt)
      {
        continue;
      }
      for (const limit of state.limits)
      {
        if (sameLimit(limit, reason) && limit.configurationId === reason.configurationId)
        {
          return stop.id;
        }
      }
    }
  }
  return undefined;
}

/**
 * List every applicable limit already reached by recorded usage so the refusal explains all
 * affected budgets.
 */
export function exceededReasons(state: BudgetState, call: BudgetPayer, now: Date): StopReason[]
{
  const reasons: StopReason[] = [];
  for (const limit of state.limits)
  {
    if (!matchesScope(limit, call))
    {
      continue;
    }
    const reason = reasonTotals(state, limit, now);
    if (reason.settledCents >= reason.ceilingCents)
    {
      reasons.push(reason);
    }
  }
  return reasons;
}
