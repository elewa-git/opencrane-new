/** @file Match settlement receipts to the original call and recognise repeated timeout reports. */
import type { history, StoredEvent } from '@opencrane/event-store';
import { effectObservedDataSchema, effectResolvedDataSchema } from '@opencrane/events-effects';
import type { EffectObservedData } from '@opencrane/events-effects/types';
import { receiptUnits } from '@opencrane/budgets-replay/totals';
import type { BudgetState, ModelUsage, ReportedUsage } from '@opencrane/budgets-replay/types';
import { costCents, models } from '@opencrane/models-pricing';

/** Check both new and saved receipts against the original call before using their price. */
export function matchesObservation(reservation: BudgetState['reservations'][number], receipt: EffectObservedData) {
  if (receipt.permitId !== reservation.id || receipt.computerId !== reservation.call.computerId ||
      receipt.tool !== reservation.call.model) return false;
  if (receipt.usage && receipt.usage.priceTableId !== reservation.call.priceTableId) return false;
  const expected = observedPayload(reservation, receipt.usage, receipt.outcome);
  return expected?.costCents === receipt.costCents;
}

/** Count a call once at the largest verified cost and flag conflicting receipts for review. */
export function reconcileCharge(r: BudgetState['reservations'][number], rows: StoredEvent[],
  cents: number, usage?: ReportedUsage) {
  const original = receiptUnits(r.call, cents, usage);
  let exact = original;
  let amount = cents;
  let evidence = usage;
  let conflict = false;
  /** Keep the counts for the higher charge even when both round to the same cent. */
  function include(value: number, detail?: ReportedUsage) {
    const candidate = receiptUnits(r.call, value, detail);
    if (candidate !== original) conflict = true;
    if (candidate > exact) {
      exact = candidate;
      amount = value;
      evidence = detail;
    }
  }
  for (const { event } of rows) {
    if (event.type === 'effect.observed') {
      const receipt = effectObservedDataSchema.parse(event.data);
      if (matchesObservation(r, receipt)) include(receipt.costCents, receipt.usage);
      else conflict = true;
    } else if (event.type === 'effect.resolved') {
      include(effectResolvedDataSchema.parse(event.data).settledCents);
    }
  }
  // A zero placeholder for missing usage is not a receipt. Older integer charges remain final.
  if (r.settledCents !== undefined && !(r.outcomeUnknown && r.settledCents === 0)) {
    if (r.settledCents === amount && !r.usage) {
      exact = receiptUnits(r.call, amount);
      evidence = undefined;
    } else include(r.settledCents, r.usage);
  }
  return { amount, exact, conflict, evidence };
}

/** Record reported usage at the original price or leave an unpriced success for review. */
export function observedPayload(reservation: BudgetState['reservations'][number],
  usage: ModelUsage | undefined, outcome: 'success' | 'error') {
  /** Prevent a newer rate for the same model from repricing an earlier call. */
  function matchesTariff(model: typeof models[number]) {
    return model.id === reservation.call.model && model.priceTableId === reservation.call.priceTableId;
  }
  if (!models.some(matchesTariff)) return undefined;
  if (!usage && outcome !== 'error') return undefined;
  try {
    let amountCents = 0;
    if (usage) {
      amountCents = costCents(reservation.call.model, usage.inputTokens, usage.outputTokens,
        usage.cachedInputTokens, usage.cacheWriteTokens, reservation.call.priceTableId);
    }
    return { permitId: reservation.id, computerId: reservation.call.computerId,
      tool: reservation.call.model, destination: 'openai', outcome, costCents: amountCents,
      ...(usage ? { usage: { ...usage, priceTableId: reservation.call.priceTableId } } : {}) };
  } catch {
    return undefined;
  }
}

/** Avoid a second uncertain outcome when a settlement already timed out. */
export function redundantTimeout(type: string, reason: string, rows: Awaited<ReturnType<typeof history>>) {
  return type === 'effect.uncertain' && reason === 'settle_timeout' && rows.some(row => row.event.type === type);
}
