/** @file Show one member's monthly model charges and the limit that applies to their assistant. */

import { totals } from '@opencrane/budgets-replay/totals';
import type { BudgetState } from '@opencrane/budgets-replay/types';
import { BudgetScope } from '@opencrane/events-fields/budget';
import type { MemberBudget } from '@opencrane/protocol-models-budgets/types';

/** Select the year and month from a UTC timestamp before grouping calls. */
const utcMonthLength = 7;

type Reservation = BudgetState['reservations'][number];

/**
 * Use the tightest monthly limit that applies to personal work. Keep an unassigned limit distinct
 * from zero.
 */
function assignedLimit(state: BudgetState, assistantId: string | null): number | null
{
  // Inherit the installation limit because personal work uses the default paying group.
  let limitCents: number | null = null;
  if (assistantId !== null && state.defaultPayingGroupId !== undefined) {
    limitCents = state.ceilingCents;
  }
  for (const ceiling of state.ceilings) {
    const assistantMatches = ceiling.scope === BudgetScope.Assistant
      && ceiling.scopeId === assistantId;
    const payerMatches = ceiling.scope === BudgetScope.PayingGroup
      && ceiling.scopeId === state.defaultPayingGroupId;
    if (!assistantMatches && !payerMatches) {
      continue;
    }
    if (limitCents === null || ceiling.ceilingCents < limitCents) {
      limitCents = ceiling.ceilingCents;
    }
  }
  if (limitCents !== null && state.defaultPayingGroupId !== undefined) {
    limitCents = Math.min(limitCents, state.ceilingCents);
  }
  return limitCents;
}

/**
 * Keep the member’s model list in a consistent order even when receipts arrive out of sequence.
 */
function modelNameOrder(first: MemberBudget['models'][number],
  second: MemberBudget['models'][number]): number
{
  return first.model.localeCompare(second.model);
}

/**
 * Show the requester’s monthly spending by model alongside the limit that applies to their
 * assistant.
 */
export function memberBudgetSummary(state: BudgetState, memberId: string,
  assistantId: string | null, now: Date): MemberBudget
{
  const timestamp = now.toISOString();
  const month = timestamp.slice(0, utcMonthLength);
  /**
   * Count calls by requester and original UTC month, even when someone else uses the same
   * assistant.
   */
  function belongsToMember(reservation: Reservation): boolean
  {
    return reservation.call.requesterId === memberId && reservation.time.startsWith(month);
  }
  const reservations = state.reservations.filter(belongsToMember);
  const memberState = { ...state, reservations };
  const usedCents = totals(memberState, now).monthCents;
  const limitCents = assignedLimit(state, assistantId);
  let leftCents: number | null = null;
  if (limitCents !== null) {
    leftCents = Math.max(0, limitCents - usedCents);
  }
  const byModel = new Map<string, Reservation[]>();
  for (const reservation of reservations) {
    const model = reservation.call.model;
    const calls = byModel.get(model) ?? [];
    calls.push(reservation);
    byModel.set(model, calls);
  }
  const models: MemberBudget['models'] = [];
  for (const [model, calls] of byModel) {
    const modelState = { ...state, reservations: calls };
    const modelUsedCents = totals(modelState, now).monthCents;
    const modelUsage = { model, usedCents: modelUsedCents };
    models.push(modelUsage);
  }
  models.sort(modelNameOrder);
  const nextMonth = Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1);
  const reset = new Date(nextMonth);
  const resetAt = reset.toISOString();
  return { limitCents, usedCents, leftCents, resetAt, models };
}
