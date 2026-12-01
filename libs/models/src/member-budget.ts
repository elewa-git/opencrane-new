import type { MemberBudget } from '@opencrane/protocol';
import { totals, type BudgetState } from './state.ts';

type Reservation = BudgetState['reservations'][number];

function monthlyUsage(state: BudgetState, now: Date): number {
  const usage = totals(state, now);
  const usedCents = usage.monthCents + usage.reservedCents;
  if (!Number.isSafeInteger(usedCents)) {
    throw new Error('Member budget total overflow');
  }
  return usedCents;
}

function assignedLimit(state: BudgetState, assistantId: string | null): number | null {
  // Inherit the installation limit because personal work uses the default paying group.
  let limitCents: number | null = null;
  if (assistantId !== null && state.defaultPayingGroupId !== undefined) {
    limitCents = state.ceilingCents;
  }
  for (const ceiling of state.ceilings) {
    const assistantMatches = ceiling.scope === 'assistant' && ceiling.scopeId === assistantId;
    const payerMatches = ceiling.scope === 'paying_group'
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

function modelNameOrder(first: MemberBudget['models'][number],
  second: MemberBudget['models'][number]): number {
  return first.model.localeCompare(second.model);
}

export function memberBudgetSummary(state: BudgetState, memberId: string,
  assistantId: string | null, now: Date): MemberBudget {
  const timestamp = now.toISOString();
  const month = timestamp.slice(0, 7);
  function belongsToMember(reservation: Reservation): boolean {
    // Show only this month on the card; spending checks still count earlier holds.
    return reservation.call.requesterId === memberId && reservation.time.startsWith(month);
  }
  const reservations = state.reservations.filter(belongsToMember);
  const memberState = { ...state, reservations };
  const usedCents = monthlyUsage(memberState, now);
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
    const modelUsedCents = monthlyUsage(modelState, now);
    const modelUsage = { model, usedCents: modelUsedCents };
    models.push(modelUsage);
  }
  models.sort(modelNameOrder);
  const reset = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1));
  return { limitCents, usedCents, leftCents, resetAt: reset.toISOString(), models };
}
