/** @file Decide whether a limit or a saved stop still prevents a model call from starting. */
import { BudgetStopCause } from '@opencrane/events-budgets/limits';

import type { BudgetState } from './state.types.ts';
import { estimatedStop, matchesScope, reasonTotals, sameLimit } from './limit-coverage.logic.ts';
import type { BudgetPayer, BudgetWork, StopReason } from './models/stop-reason.model.ts';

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
