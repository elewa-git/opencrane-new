/** @file Replay the stops saved when spending reached a limit and the turns they closed. */
import type { EventEnvelope, EventInput } from '@opencrane/events-envelope/types';
import { BudgetStopCause, budgetExhaustedDataSchema } from '@opencrane/events-budgets/limits';
import { BudgetScope } from '@opencrane/events-fields/budget';

import type { BudgetState, ModelCall } from './state.types.ts';
import { estimatedStop, matchesScope, reasonTotals } from './limit-coverage.logic.ts';
import type { StopReason } from './models/stop-reason.model.ts';
import { missingStop } from './stop-message.logic.ts';

/** Keep the original stop for a turn even when the event is seen again. */
function stopWork(state: BudgetState, work: Pick<ModelCall, 'conversationId' | 'turnId'>,
  stopId: string)
{
  /** Identify the same turn within its conversation. */
  function matchesWork(saved: BudgetState['stoppedWork'][number])
  {
    return saved.conversationId === work.conversationId && saved.turnId === work.turnId;
  }
  if (!state.stoppedWork.some(matchesWork))
  {
    state.stoppedWork.push({ conversationId: work.conversationId, turnId: work.turnId, stopId });
  }
}

/**
 * Keep a refusal caused by usage on the affected request so other replies can finish. Apply
 * administrative stops to matching work.
 */
export function recordStop(state: BudgetState, event: Pick<EventEnvelope, 'id'>, reasons: StopReason[])
{
  state.stops.push({ id: event.id, position: state.sequence, reasons });
  // A metered refusal belongs to the next paid request. Other replies can still finish.
  /** Distinguish a refusal of the next call from a stop affecting current work. */
  function refusesNextCall(reason: StopReason)
  {
    return reason.reason === BudgetStopCause.LimitReached;
  }
  if (reasons.every(refusesNextCall))
    return;
  for (const reservation of state.reservations)
  {
    for (const reason of reasons)
    {
      if (estimatedStop(reason) && reservation.amountCents === 0)
        continue;
      if (matchesScope(reason, reservation.call))
      {
        stopWork(state, reservation.call, event.id);
        break;
      }
    }
  }
}

/** Replay earlier limits as well as explicit stop reasons and references. */
export function applyExhaustion<Payload>(state: BudgetState, event: EventInput<Payload>)
{
  const payload = budgetExhaustedDataSchema.parse(event.data);
  if ('stopId' in payload)
  {
    const stopId = payload.stopId;
    /** Look up the original stop before using its reasons. */
    function matchesStop(stop: BudgetState['stops'][number])
    {
      return stop.id === stopId;
    }
    if (!state.stops.some(matchesStop))
    {
      throw new Error(missingStop);
    }
    stopWork(state, payload.work, stopId);
    return;
  }
  let reasons: StopReason[];
  if ('reasons' in payload)
  {
    reasons = payload.reasons;
  }
  else
  {
    reasons = [];
    for (const limit of state.limits)
    {
      if (limit.scope !== payload.scope)
      {
        continue;
      }
      if (limit.scope !== BudgetScope.Organisation && 'scopeId' in payload && limit.scopeId !== payload.scopeId)
      {
        continue;
      }
      const reason = reasonTotals(state, limit, new Date(event.time));
      reason.reason = BudgetStopCause.LegacyExhaustion;
      reasons.push(reason);
    }
  }
  recordStop(state, event, reasons);
  if ('work' in payload && payload.work)
  {
    stopWork(state, payload.work, event.id);
  }
}
