/** @file Combine a call with its provider reports to show what is known about its cost. */
import { currentEffectState, reportedCharge } from '@opencrane/budgets-accounting/effects';
import { effectResolvedDataSchema, effectObservedDataSchema, effectUncertainDataSchema } from '@opencrane/events-effects';
import type { StoredEvent } from '@opencrane/event-store/contract';
import type { BudgetState } from '@opencrane/budgets-replay/types';

/**
 * Show the latest decision alongside the provider’s reports so an unresolved disagreement stays
 * visible.
 */
export function effectStatus(r: BudgetState['reservations'][number], rows: StoredEvent[])
{
  const permitId = r.id;
  const observed = rows.filter(row => row.event.type === 'effect.observed').map(row => ({
    eventId: row.event.id, ...effectObservedDataSchema.parse(row.event.data),
  }));
  const uncertain = rows.filter(row => row.event.type === 'effect.uncertain').map(row => effectUncertainDataSchema.parse(row.event.data));
  const resolutions = rows.filter(row => row.event.type === 'effect.resolved').map(row => effectResolvedDataSchema.parse(row.event.data));
  const resolution = resolutions.at(-1);
  const amounts = observed.map(o => o.costCents);
  const settledCents = reportedCharge(r);
  const { state, conflict } = currentEffectState(r.outcomeUnknown === true,
    settledCents, amounts, resolution);
  return { permitId, reservationId: r.id, reservedAt: r.time, reservedCents: 0,
    settledCents, model: r.call.model, priceTableId: r.call.priceTableId,
    sequence: rows.at(-1)?.sequence ?? 0, state, label: { outcome_unknown: 'Outcome unknown', resolution_pending: 'Resolution pending', released: 'Not sent', settled: 'Settled' }[state],
    conflict, reasons: [...new Set(uncertain.map(e => e.reason))],
    observations: observed.map(o => ({ eventId: o.eventId, outcome: o.outcome, costCents: o.costCents, usage: o.usage })),
    resolution: resolution ? { outcome: resolution.outcome, settledCents: resolution.settledCents, evidence: resolution.evidence } : null };
}
