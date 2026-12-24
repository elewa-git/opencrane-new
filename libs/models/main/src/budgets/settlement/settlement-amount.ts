/** @file Match settlement receipts to the original call and recognise repeated timeout reports. */
import { receiptUnits } from '@opencrane/budgets-replay/totals';
import type { BudgetState, ModelUsage, ReportedUsage } from '@opencrane/budgets-replay/types';
import type { StoredEvent } from '@opencrane/event-store';
import {
  EffectEventType,
  effectObservedDataSchema,
  effectResolvedDataSchema,
} from '@opencrane/events-effects';
import type { EffectObservedData } from '@opencrane/events-effects/types';
import { EffectReason, ObservationOutcome } from '@opencrane/events-effects/values';
import { ProviderService } from '@opencrane/events-models-providers/choices';
import { costCents, models } from '@opencrane/models-pricing';

/** Check both new and saved receipts against the original call before using their price. */
export function matchesObservation(
  reservation: BudgetState['reservations'][number],
  receipt: EffectObservedData,
): boolean
{
  if (receipt.permitId !== reservation.id || receipt.computerId !== reservation.call.computerId)
    return false;
  if (receipt.tool !== reservation.call.model)
    return false;
  if (receipt.usage && receipt.usage.priceTableId !== reservation.call.priceTableId)
    return false;
  const expected = observedPayload(reservation, receipt.usage, receipt.outcome);
  return expected?.costCents === receipt.costCents;
}

/** Count a call once at the largest verified cost and flag conflicting receipts for review. */
export function reconcileCharge(
  reservation: BudgetState['reservations'][number],
  rows: StoredEvent[],
  cents: number,
  usage?: ReportedUsage,
)
{
  const original = receiptUnits(reservation.call, cents, usage);
  let exact = original;
  let amount = cents;
  let evidence = usage;
  let conflict = false;

  /** Keep the counts for the higher charge even when both round to the same cent. */
  function include(value: number, detail?: ReportedUsage)
  {
    const candidate = receiptUnits(reservation.call, value, detail);
    if (candidate !== original)
      conflict = true;
    if (candidate > exact) {
      exact = candidate;
      amount = value;
      evidence = detail;
    }
  }

  for (const { event } of rows) {
    if (event.type === EffectEventType.Observed) {
      const receipt = effectObservedDataSchema.parse(event.data);
      if (matchesObservation(reservation, receipt))
        include(receipt.costCents, receipt.usage);
      else
        conflict = true;
    } else if (event.type === EffectEventType.Resolved) {
      const resolution = effectResolvedDataSchema.parse(event.data);
      include(resolution.settledCents);
    }
  }
  // A zero placeholder for missing usage is not a receipt. Older integer charges remain final.
  const placeholder = reservation.outcomeUnknown && reservation.settledCents === 0;
  if (reservation.settledCents !== undefined && !placeholder) {
    if (reservation.settledCents === amount && !reservation.usage) {
      exact = receiptUnits(reservation.call, amount);
      evidence = undefined;
    } else {
      include(reservation.settledCents, reservation.usage);
    }
  }
  return { amount, exact, conflict, evidence };
}

/** Record reported usage at the original price or leave an unpriced success for review. */
export function observedPayload(
  reservation: BudgetState['reservations'][number],
  usage: ModelUsage | undefined,
  outcome: EffectObservedData['outcome'],
): EffectObservedData | undefined
{
  const call = reservation.call;

  /** Prevent a newer rate for the same model from repricing an earlier call. */
  function matchesTariff(model: typeof models[number])
  {
    return model.id === call.model && model.priceTableId === call.priceTableId;
  }

  if (!models.some(matchesTariff))
    return undefined;
  if (!usage && outcome !== ObservationOutcome.Error)
    return undefined;
  try {
    let amountCents = 0;
    if (usage) {
      amountCents = costCents(
        call.model, usage.inputTokens, usage.outputTokens,
        usage.cachedInputTokens, usage.cacheWriteTokens, call.priceTableId,
      );
    }
    return {
      permitId: reservation.id,
      computerId: call.computerId,
      tool: call.model,
      destination: ProviderService.OpenAI,
      outcome,
      costCents: amountCents,
      ...(usage ? { usage: { ...usage, priceTableId: call.priceTableId } } : {}),
    };
  } catch {
    return undefined;
  }
}

/** Avoid a second uncertain outcome when a settlement already timed out. */
export function redundantTimeout(type: string, reason: string, rows: StoredEvent[]): boolean
{
  if (type !== EffectEventType.Uncertain || reason !== EffectReason.SettleTimeout)
    return false;

  /** Recognise the earlier report in this reservation's stream. */
  function sameEffect(row: StoredEvent): boolean
  {
    return row.event.type === type;
  }

  return rows.some(sameEffect);
}
