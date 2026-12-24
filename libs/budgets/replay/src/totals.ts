/** @file Rebuild daily and monthly spending from saved charges before rounding for display. */
import { costUnits, roundedCents, unitsPerCent } from '@opencrane/models-pricing';

import type { BudgetState, ModelCall, ReportedUsage } from './state.types.ts';

/** Rebuild an exact price from the original tariff. Older and manual receipts give whole cents. */
export function receiptUnits(call: ModelCall, cents: number, usage?: ReportedUsage) {
  if (!usage) return BigInt(cents) * unitsPerCent;
  if (usage.priceTableId !== call.priceTableId) throw new Error('Settlement tariff changed');
  const units = costUnits(call.model, usage.inputTokens, usage.outputTokens,
    usage.cachedInputTokens, usage.cacheWriteTokens, call.priceTableId);
  if (roundedCents(units) !== cents) throw new Error('Settlement amount does not match usage');
  return units;
}
/** Preserve fractions until all calls in the period have been added together. */
export function settledUnits(call: BudgetState['reservations'][number]) {
  return receiptUnits(call.call, call.settledCents ?? 0, call.usage);
}
/** Count complete cents towards an integer limit so display rounding cannot stop a call early. */
export function wholeCents(units: bigint) {
  return safeTotal(units / unitsPerCent);
}

/**
 * Sum reported charges by the original call’s UTC day and month, including receipts that arrived
 * after a reset.
 */
export function periodUsage(state: BudgetState, now: Date, scope?: { scope: 'paying_group' | 'assistant'; scopeId: string }) {
  const day = now.toISOString().slice(0, 10), month = day.slice(0, 7);
  let today = 0n, monthly = 0n;
  for (const r of state.reservations) {
    if (scope && (scope.scope === 'paying_group' ? r.call.payingGroupId : r.call.assistantId) !== scope.scopeId) continue;
    if (r.settledCents === undefined) continue;
    const units = settledUnits(r);
    if (r.time.startsWith(day)) today += units;
    if (r.time.startsWith(month)) monthly += units;
  }
  return { today, monthly };
}
/**
 * Return spending for the installation or a selected payer or assistant using the same period
 * rules.
 */
export function totals(state: BudgetState, now = new Date(), scope?: Parameters<typeof periodUsage>[2]) {
  return periodTotals(state, periodUsage(state, now, scope), scope);
}
/**
 * Round each period once for display and show zero reserved funds because calls incur charges
 * only when usage is reported.
 */
function periodTotals(state: BudgetState, usage: ReturnType<typeof periodUsage>, scope?: Parameters<typeof periodUsage>[2]) {
  const todayCents = roundedCents(usage.today);
  const monthCents = roundedCents(usage.monthly);
  const reservedCents = 0;
  return { todayCents, monthCents, reservedCents, dailyCeilingCents: state.dailyCeilingCents,
    ceilingCents: scope ? state.ceilings.find(c => c.scope === scope.scope && c.scopeId === scope.scopeId)?.ceilingCents : state.ceilingCents };
}
/** Reject a total that would lose precision when converted to cents. */
export function safeTotal(value: bigint) {
  const result = Number(value);
  if (!Number.isSafeInteger(result)) throw new Error('Budget total overflow');
  return result;
}
/**
 * Show the limits and recorded stops alongside spending. Compare exact costs with each limit
 * before display rounding.
 */
export function budgetSummary(state: BudgetState, now = new Date()) {
  /**
   * Check a payer or assistant against its own monthly usage so unrelated calls cannot exhaust
   * its limit.
   */
  function ceilingSummary(ceiling: BudgetState['ceilings'][number]) {
    const usage = periodUsage(state, now, ceiling);
    return { ...ceiling, ...periodTotals(state, usage, ceiling),
      monthlyLimitReached: wholeCents(usage.monthly) >= ceiling.ceilingCents };
  }
  const ceilings = state.ceilings.map(ceilingSummary);
  const usage = periodUsage(state, now);
  return { ...periodTotals(state, usage), stops: state.stops, stoppedWork: state.stoppedWork,
    monthlyLimitReached: wholeCents(usage.monthly) >= state.ceilingCents,
    dailyLimitReached: wholeCents(usage.today) >= state.dailyCeilingCents,
    sequence: state.sequence, defaultPayingGroupId: state.defaultPayingGroupId ?? null,
    periodStart: state.periodStart ?? null, ceilings };
}
