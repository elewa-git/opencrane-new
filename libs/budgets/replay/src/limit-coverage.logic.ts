/** @file Work out which calls a spending limit covers and how much of it has been used. */
import { BudgetPeriod, BudgetStopCause } from '@opencrane/events-budgets/limits';
import { BudgetScope } from '@opencrane/events-fields/budget';

import type { BudgetState } from './state.types.ts';
import { periodUsage, utcPeriods, wholeCents } from './totals.ts';
import type { BudgetPayer, StopReason } from './models/stop-reason.model.ts';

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

/** Keep daily and monthly limits for the same payer separate. */
export function sameLimit(left: StopReason, right: StopReason)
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
export function periodDates(kind: StopReason['kind'], now: Date)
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
export function reasonTotals(state: BudgetState, limit: StopReason, now: Date): StopReason
{
  const scope = limit.scope === BudgetScope.Organisation ? undefined : limit;
  const usage = periodUsage(state, now, scope);
  const units = limit.kind === BudgetPeriod.Day ? usage.today : usage.monthly;
  return { ...limit, ...periodDates(limit.kind, now), settledCents: wholeCents(units),
    reservedCents: 0, attemptedBoundCents: 0 };
}

/** Identify older refusals based on expected cost so replay cannot apply them to new calls. */
export function estimatedStop(reason: StopReason)
{
  return reason.reason === BudgetStopCause.BoundRefused || (reason.reason === BudgetStopCause.CeilingLowered &&
    reason.reservedCents > 0 && reason.settledCents < reason.ceilingCents);
}
