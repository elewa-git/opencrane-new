/** @file Rebuild daily and monthly spending from saved charges before rounding for display. */
import { BudgetScope } from '@opencrane/events-fields/budget';
import { costUnits, roundedCents, unitsPerCent } from '@opencrane/models-pricing';

import type { BudgetState, ModelCall, ReportedUsage } from './state.types.ts';

const isoDayLength = 10;
const isoMonthLength = 7;

type Ceiling = BudgetState['ceilings'][number];
type SpendingScope = {
  scope: Ceiling['scope'];
  scopeId: Ceiling['scopeId'];
};

/** Rebuild an exact price from the original tariff. Older and manual receipts give whole cents. */
export function receiptUnits(call: ModelCall, cents: number, usage?: ReportedUsage)
{
  if (!usage)
    return BigInt(cents) * unitsPerCent;
  if (usage.priceTableId !== call.priceTableId)
    throw new Error('Settlement tariff changed');
  const units = costUnits(call.model, usage.inputTokens, usage.outputTokens,
    usage.cachedInputTokens, usage.cacheWriteTokens, call.priceTableId);
  if (roundedCents(units) !== cents)
    throw new Error('Settlement amount does not match usage');
  return units;
}

/** Preserve fractions until all calls in the period have been added together. */
export function settledUnits(call: BudgetState['reservations'][number])
{
  return receiptUnits(call.call, call.settledCents ?? 0, call.usage);
}

/** Count complete cents towards an integer limit so display rounding cannot stop a call early. */
export function wholeCents(units: bigint)
{
  return safeTotal(units / unitsPerCent);
}

/** Count a charge against the payer or assistant named in the original request. */
function countsTowardsLimit(call: ModelCall, scope: SpendingScope)
{
  if (scope.scope === BudgetScope.PayingGroup)
    return call.payingGroupId === scope.scopeId;

  return call.assistantId === scope.scopeId;
}

/** Use the same UTC month and day for a spending total and the stop it can trigger. */
export function utcPeriods(now: Date)
{
  const date = now.toISOString();
  const day = date.slice(0, isoDayLength);
  const month = date.slice(0, isoMonthLength);
  return { day, month };
}

/** Sum charges by the original call’s UTC day and month, even for a late receipt. */
export function periodUsage(state: BudgetState, now: Date, scope?: SpendingScope)
{
  const { day, month } = utcPeriods(now);
  let today = 0n;
  let monthly = 0n;
  for (const reservation of state.reservations)
  {
    if (scope && !countsTowardsLimit(reservation.call, scope))
      continue;
    if (reservation.settledCents === undefined)
      continue;

    const units = settledUnits(reservation);
    if (reservation.time.startsWith(day))
      today += units;
    if (reservation.time.startsWith(month))
      monthly += units;
  }
  return { today, monthly };
}

/** Use the same period rules for the installation, a paying group and an assistant. */
export function totals(state: BudgetState, now = new Date(), scope?: SpendingScope)
{
  const usage = periodUsage(state, now, scope);
  return periodTotals(state, usage, scope);
}

/** Leave an unset group or assistant limit absent even when the silo has a limit. */
function monthlyLimit(state: BudgetState, scope?: SpendingScope)
{
  if (!scope)
    return state.ceilingCents;

  const { scopeId, scope: payer } = scope;
  /** Keep a group and an assistant with the same identifier separate. */
  function matches(ceiling: Ceiling)
  {
    return ceiling.scope === payer && ceiling.scopeId === scopeId;
  }
  const ceiling = state.ceilings.find(matches);
  return ceiling?.ceilingCents;
}

/** Round each period once. Pending calls do not count as billed usage. */
function periodTotals(
  state: BudgetState,
  usage: ReturnType<typeof periodUsage>,
  scope?: SpendingScope,
)
{
  const todayCents = roundedCents(usage.today);
  const monthCents = roundedCents(usage.monthly);
  const reservedCents = 0;
  const dailyCeilingCents = state.dailyCeilingCents;
  const ceilingCents = monthlyLimit(state, scope);
  return { todayCents, monthCents, reservedCents, dailyCeilingCents, ceilingCents };
}

/** Reject a total that would lose precision when converted to cents. */
export function safeTotal(value: bigint)
{
  const result = Number(value);
  if (!Number.isSafeInteger(result))
    throw new Error('Budget total overflow');
  return result;
}

/**
 * Show the limits and recorded stops alongside spending. Compare exact costs with each limit
 * before display rounding.
 */
export function budgetSummary(state: BudgetState, now = new Date())
{
  /**
   * Check a payer or assistant against its own monthly usage so unrelated calls cannot exhaust
   * its limit.
   */
  function ceilingSummary(ceiling: Ceiling)
  {
    const usage = periodUsage(state, now, ceiling);
    const cost = periodTotals(state, usage, ceiling);
    const monthlyLimitReached = wholeCents(usage.monthly) >= ceiling.ceilingCents;
    return { ...ceiling, ...cost, monthlyLimitReached };
  }
  const ceilings = state.ceilings.map(ceilingSummary);
  const usage = periodUsage(state, now);
  const cost = periodTotals(state, usage);
  return {
    ...cost,
    stops: state.stops,
    stoppedWork: state.stoppedWork,
    monthlyLimitReached: wholeCents(usage.monthly) >= state.ceilingCents,
    dailyLimitReached: wholeCents(usage.today) >= state.dailyCeilingCents,
    sequence: state.sequence,
    defaultPayingGroupId: state.defaultPayingGroupId ?? null,
    periodStart: state.periodStart ?? null,
    ceilings,
  };
}
