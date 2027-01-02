/** @file Replay changes to spending limits and work out whether each change stops existing work. */
import { z } from 'zod';
import { readEventFields } from '@opencrane/events-envelope/fields';
import type { EventInput } from '@opencrane/events-envelope/types';
import {
  BudgetPeriod, BudgetStopCause, budgetStopReasonSchema,
} from '@opencrane/events-budgets/limits';
import { BudgetScope } from '@opencrane/events-fields/budget';

import { ceilingsSchema, stateSchema } from './snapshot.ts';
import type { BudgetState } from './state.types.ts';
import { safeTotal } from './totals.ts';
import { matchesScope, periodDates, reasonTotals, sameLimit } from './limit-coverage.logic.ts';
import type { StopReason } from './models/stop-reason.model.ts';
import { recordStop } from './recorded-stops.logic.ts';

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
export function applyCeiling<Payload>(state: BudgetState, event: EventInput<Payload>,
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
export function applyStopConfiguration<Payload>(state: BudgetState, event: EventInput<Payload>)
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
