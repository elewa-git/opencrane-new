/** @file Match settlement receipts to the original call and recognise repeated timeout reports. */
import { receiptUnits } from '@opencrane/budgets-replay/totals';
import type { BudgetState, ModelUsage, ReportedUsage } from '@opencrane/budgets-replay/types';
import type { StoredEvent } from '@opencrane/event-store/contract';
import {
  EffectEventType,
  effectObservedDataSchema,
  effectResolvedDataSchema,
  effectUncertainDataSchema,
} from '@opencrane/events-effects';
import type { EffectObservedData, EffectUncertainData } from '@opencrane/events-effects/types';
import { EffectEvidenceKind, EffectReason, EffectResolution, ObservationOutcome } from '@opencrane/events-effects/values';
import { PrincipalKind } from '@opencrane/events-envelope';
import type { EventEnvelope } from '@opencrane/events-envelope/types';
import { ProviderService } from '@opencrane/events-models-providers/choices';
import { sha256HexOfJson } from '@opencrane/events-digest';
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

/** Find the original tariff even if the model has since been retired. */
function hasReceiptTariff(reservation: BudgetState['reservations'][number]): boolean
{
  const call = reservation.call;

  /** Prevent a newer rate for the same model from repricing an earlier call. */
  function matchesTariff(model: typeof models[number])
  {
    return model.id === call.model && model.priceTableId === call.priceTableId;
  }

  return models.some(matchesTariff);
}

/** Record reported usage at the original price or leave an unpriced success for review. */
export function observedPayload(
  reservation: BudgetState['reservations'][number],
  usage: ModelUsage | undefined,
  outcome: EffectObservedData['outcome'],
): EffectObservedData | undefined
{
  const call = reservation.call;
  if (!hasReceiptTariff(reservation))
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
function redundantTimeout(
  type: typeof EffectEventType.Observed | typeof EffectEventType.Uncertain,
  reason: EffectUncertainData['reason'],
  rows: StoredEvent[],
): boolean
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


/** Treat an omitted optional count like an undefined value and both forms of zero alike. */
function sameUsage(first: EffectObservedData['usage'], second: EffectObservedData['usage']): boolean
{
  if (!first || !second)
    return first === second;
  return first.priceTableId === second.priceTableId &&
    first.inputTokens === second.inputTokens &&
    first.outputTokens === second.outputTokens &&
    first.cachedInputTokens === second.cachedInputTokens &&
    first.cacheWriteTokens === second.cacheWriteTokens;
}

/** Compare the fields the writer saves, including the counts before rounding to cents. */
function sameReport(
  row: StoredEvent,
  report: EffectObservedData | EffectUncertainData,
): boolean
{
  if ('reason' in report) {
    const saved = effectUncertainDataSchema.safeParse(row.event.data);
    return saved.success && saved.data.permitId === report.permitId &&
      saved.data.computerId === report.computerId && saved.data.reason === report.reason;
  }
  const result = effectObservedDataSchema.safeParse(row.event.data);
  if (!result.success)
    return false;
  const saved = result.data;
  return saved.permitId === report.permitId && saved.computerId === report.computerId &&
    saved.tool === report.tool && saved.destination === report.destination &&
    saved.outcome === report.outcome && saved.costCents === report.costCents &&
    sameUsage(saved.usage, report.usage);
}

/** Skip a repeated report and preserve the existing event identifiers for later corrections. */
export function nextReportId(
  rows: StoredEvent[],
  type: typeof EffectEventType.Observed | typeof EffectEventType.Uncertain,
  report: EffectObservedData | EffectUncertainData,
  reason: EffectUncertainData['reason'],
): string | undefined
{
  if (redundantTimeout(type, reason, rows))
    return undefined;
  const identifier = `${report.permitId}:${type}`;
  let hasEarlierReport = false;
  for (const row of rows) {
    if (row.event.type !== type)
      continue;
    if (sameReport(row, report))
      return undefined;
    hasEarlierReport = true;
  }
  if (hasEarlierReport)
    return `${identifier}:${sha256HexOfJson(report)}`;
  return identifier;
}


/** Find the hold that owns a receipt before applying a charge or releasing money. */
export function findReservation(state: BudgetState, id: string)
{
  /** Match the permit to its original hold. */
  function matches(reservation: BudgetState['reservations'][number])
  {
    return reservation.id === id;
  }

  return state.reservations.find(matches);
}

/** Reject a resolution unless the named person recorded it for the same reservation and permit. */
export function resolvedCharge(state: BudgetState, event: EventEnvelope)
{
  const resolution = effectResolvedDataSchema.parse(event.data);
  const reservation = findReservation(state, resolution.reservationId);
  if (!reservation || reservation.id !== resolution.permitId ||
    event.principal?.kind !== PrincipalKind.Human || event.principal.id !== resolution.resolvedBy)
    throw new Error('Invalid resolution');

  /** Only dispatch records can confirm that a call was never sent. */
  function provesNoDispatch(evidence: typeof resolution.evidence[number])
  {
    return evidence.kind === EffectEvidenceKind.DispatchRecord;
  }

  const released = resolution.outcome === EffectResolution.Released &&
    resolution.evidence.every(provesNoDispatch);
  return { reservation, released, cents: resolution.settledCents };
}

/** Reject a malformed receipt or record why the original call could not be priced. */
export function checkedReport(
  reservation: BudgetState['reservations'][number],
  observed: EffectObservedData | undefined,
  reason: EffectUncertainData['reason'],
  usage: ModelUsage | undefined,
): EffectObservedData | EffectUncertainData
{
  if (observed)
    return effectObservedDataSchema.parse(observed);
  const uncertainty = {
    permitId: reservation.id,
    computerId: reservation.call.computerId,
    reason: hasReceiptTariff(reservation) && !usage ? reason : EffectReason.UnknownTariff,
  };
  return effectUncertainDataSchema.parse(uncertainty);
}
