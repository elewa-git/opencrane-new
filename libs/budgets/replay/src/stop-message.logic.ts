/** @file Explain a spending stop to the person whose call it refused. */
import { BudgetScope } from '@opencrane/events-fields/budget';

import type { BudgetState, ModelCall } from './state.types.ts';
import { matchesScope } from './limit-coverage.logic.ts';
import type { StopReason } from './models/stop-reason.model.ts';

/** Report an event or call that refers to a stop missing from the budget history. */
export const missingStop = 'Unknown budget stop';

/** Name the kind of limit without disclosing another payer’s spending. */
function capMessage(reason: StopReason): string
{
  if (reason.scope === BudgetScope.Organisation)
  {
    return `Silo spending cap reached (${reason.kind})`;
  }
  if (reason.scope === BudgetScope.PayingGroup)
  {
    return 'Paying group spending cap reached';
  }
  return 'Assistant spending cap reached';
}

/** Explain only the limits that affected this call. */
export function budgetStopMessage(state: BudgetState, call: ModelCall, stopId: string): string
{
  /** Look up the original stop before using its reasons. */
  function matchesStop(stop: BudgetState['stops'][number])
  {
    return stop.id === stopId;
  }
  const stop = state.stops.find(matchesStop);
  if (!stop)
  {
    throw new Error(missingStop);
  }
  const messages: string[] = [];
  // Keep the saved cause after recovery, but omit caps belonging to other work.
  for (const reason of stop.reasons)
  {
    if (matchesScope(reason, call))
    {
      messages.push(capMessage(reason));
    }
  }
  return messages.join('; ') +
    '; ask an Owner or Admin or wait for the next UTC budget period';
}
