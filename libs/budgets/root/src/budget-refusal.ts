/** @file Refuse a model call that a spending stop covers and keep its turn stopped afterwards. */
import type { AppendBudgetChange } from '@opencrane/budgets-writer/types';
import { budgetStopId } from '@opencrane/budgets-replay/active-stops';
import { budgetStopMessage } from '@opencrane/budgets-replay/stop-message';
import type { BudgetState, ModelCall } from '@opencrane/budgets-replay/types';
import { checkRootGrant } from './root-budget.ts';

/** Tell the caller which limit stopped the work. The message is safe to show to the requester. */
export class BudgetRefused extends Error {}


/** Record the first refusal for a turn so increasing the limit later cannot restart that turn. */
export async function recordRefusedWork(state: BudgetState, call: ModelCall, stopId: string,
  fresh: (() => Promise<void>) | undefined, append: AppendBudgetChange) {
  /**
   * Recognise a repeated refusal by both conversation and turn, even after a different limit
   * takes effect.
   */
  function matchesWork(work: BudgetState['stoppedWork'][number]) {
    return work.conversationId === call.conversationId && work.turnId === call.turnId;
  }
  if (state.stoppedWork.some(matchesWork)) {
    return;
  }
  const work = { conversationId: call.conversationId, turnId: call.turnId };
  const refusal = { stopId, work };
  // Save the refused turn before replying so a later limit change cannot reopen it.
  await fresh?.();
  await append('budget.exhausted', refusal);
}

/** Explain the relevant spending stop to the caller before any further work proceeds. */
export function requireBudget(state: BudgetState, call: ModelCall, now: Date,
  admittedAt?: number) {
  const stopId = budgetStopId(state, call, now, admittedAt);
  if (stopId !== undefined) {
    const message = budgetStopMessage(state, call, stopId);
    throw new BudgetRefused(message);
  }
}

/**
 * Check the run first and save any refusal against this turn before reporting it to the caller.
 */
export async function checkBudget(state: BudgetState, call: ModelCall, fresh: () => Promise<void>,
  admittedAt: number, rootId: string | undefined, now: () => Date, append: AppendBudgetChange) {
  const position = await checkRootGrant(state, call, rootId, now(), fresh, append, admittedAt);
  const stopId = budgetStopId(state, call, now(), position);
  if (stopId !== undefined) {
    await recordRefusedWork(state, call, stopId, fresh, append);
    requireBudget(state, call, now(), position);
  }
}
