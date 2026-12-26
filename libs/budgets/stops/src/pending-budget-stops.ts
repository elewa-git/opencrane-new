/** @file Select spending stops to deliver before sending more work to a computer. */

import type { StoredEvent } from '@opencrane/event-store/contract';
import { agentTurnStopRequestedDataSchema } from '@opencrane/events-conversations-turns/lifecycle';
import { z } from 'zod';

/** Read the turn identifier shared by successful and failed completions. */
const turnIdData = z.object({ turnId: z.string() });

type BudgetStop = Extract<z.infer<typeof agentTurnStopRequestedDataSchema>, { reason: 'budget' }>;

/** Keep the first saved spending stop for each turn still waiting to finish. */
export function pendingBudgetStops(rows: StoredEvent[], closed: Set<string>) {
  const finished = new Set(closed);
  const stops = new Map<string, BudgetStop>();
  for (const row of rows) {
    if (['agent.turn_completed', 'agent.turn_failed'].includes(row.event.type)) {
      finished.add(turnIdData.parse(row.event.data).turnId);
    }
    if (row.event.type !== 'agent.turn_stop_requested') continue;
    const stop = agentTurnStopRequestedDataSchema.parse(row.event.data);
    if ('reason' in stop && !stops.has(stop.turnId)) stops.set(stop.turnId, stop);
  }
  for (const turnId of finished) stops.delete(turnId);
  return [...stops.values()];
}

export type { BudgetStop };
