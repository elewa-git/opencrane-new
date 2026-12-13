import type { StoredEvent } from '@opencrane/event-store';
import { effectObservedDataSchema, effectResolvedDataSchema } from '@opencrane/events';
import { costCents, models, roundingUnits, type BudgetState, type ModelUsage } from './state.ts';

/** Count a call once at the largest reported cost and flag conflicting receipts for review. */
export function reconcileCharge(r: BudgetState['reservations'][number], rows: StoredEvent[],
  cents: number, rounding: number) {
  let amount = cents;
  let credit = rounding;
  let conflict = false;
  /** For equal rounded cents, the smaller rounding credit identifies the higher exact cost. */
  function include(value: number, units: number) {
    if (value !== cents || units !== rounding) conflict = true;
    if (value > amount || (value === amount && units < credit)) {
      amount = value;
      credit = units;
    }
  }
  for (const { event } of rows) {
    if (event.type === 'effect.observed') {
      const receipt = effectObservedDataSchema.parse(event.data);
      include(receipt.costCents, receipt.usage ? roundingUnits(receipt.usage, r.call) : 0);
    } else if (event.type === 'effect.resolved') {
      include(effectResolvedDataSchema.parse(event.data).settledCents, 0);
    }
  }
  // A zero placeholder for missing usage is not a receipt. Older integer charges remain final.
  if (r.settledCents !== undefined && !(r.outcomeUnknown && r.settledCents === 0)) {
    if (r.settledCents === amount && r.roundingUnits === undefined) credit = 0;
    else include(r.settledCents, r.roundingUnits ?? 0);
  }
  return { amount, credit, conflict };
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
