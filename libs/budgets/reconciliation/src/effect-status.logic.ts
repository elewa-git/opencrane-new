/** @file Combine a call with its provider reports to show what is known about its cost. */
import type { z } from 'zod';

import { currentEffectState, reportedCharge } from '@opencrane/budgets-accounting/effects';
import {
  effectResolvedDataSchema, effectObservedDataSchema, effectUncertainDataSchema, EffectEventType,
} from '@opencrane/events-effects';
import type { StoredEvent } from '@opencrane/event-store/contract';
import type { BudgetState } from '@opencrane/budgets-replay/types';

type Observed = z.infer<typeof effectObservedDataSchema>;

/** Keep what one provider report said about the call. */
type Observation = {
  eventId: string;
  outcome: Observed['outcome'];
  costCents: Observed['costCents'];
  usage: Observed['usage'];
};

/**
 * Show the latest decision alongside the provider’s reports so an unresolved disagreement stays
 * visible.
 */
export function effectStatus(r: BudgetState['reservations'][number], rows: StoredEvent[])
{
  const permitId = r.id;
  const observations: Observation[] = [];
  const amounts: Array<Observed['costCents']> = [];
  const reasons = new Set<z.infer<typeof effectUncertainDataSchema>['reason']>();
  let resolution: z.infer<typeof effectResolvedDataSchema> | undefined;
  for (const { event } of rows)
  {
    if (event.type === EffectEventType.Observed)
    {
      const { outcome, costCents, usage } = effectObservedDataSchema.parse(event.data);
      observations.push({ eventId: event.id, outcome, costCents, usage });
      amounts.push(costCents);
    }
    if (event.type === EffectEventType.Uncertain)
    {
      const uncertain = effectUncertainDataSchema.parse(event.data);
      reasons.add(uncertain.reason);
    }
    if (event.type === EffectEventType.Resolved)
      resolution = effectResolvedDataSchema.parse(event.data);
  }
  const settledCents = reportedCharge(r);
  const { state, conflict } = currentEffectState(r.outcomeUnknown === true,
    settledCents, amounts, resolution);
  return { permitId, reservationId: r.id, reservedAt: r.time, reservedCents: 0,
    settledCents, model: r.call.model, priceTableId: r.call.priceTableId,
    sequence: rows.at(-1)?.sequence ?? 0, state, label: { outcome_unknown: 'Outcome unknown', resolution_pending: 'Resolution pending', released: 'Not sent', settled: 'Settled' }[state],
    conflict, reasons: [...reasons], observations,
    resolution: resolution ? { outcome: resolution.outcome, settledCents: resolution.settledCents, evidence: resolution.evidence } : null };
}
