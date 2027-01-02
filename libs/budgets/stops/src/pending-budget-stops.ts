/** @file Select spending stops to deliver before sending more work to a computer. */

import { z } from 'zod';

import type { StoredEvent } from '@opencrane/event-store/contract';
import { ConversationEventType } from '@opencrane/events-conversations/names';
import { ComputerReportType } from '@opencrane/events-conversations-reports';
import { agentTurnStopRequestedDataSchema } from '@opencrane/events-conversations-turns/lifecycle';

import type { BudgetStop } from './budget-stop.types.ts';

/** Read the turn identifier shared by successful and failed completions. */
const turnIdData = z.object({ turnId: z.string() });

/** Keep the first saved spending stop for each turn still waiting to finish. */
export function pendingBudgetStops(rows: StoredEvent[], closed: Set<string>)
{
  const finished = new Set(closed);
  const stops = new Map<string, BudgetStop>();
  for (const row of rows) {
    const type = row.event.type;
    if (type === ComputerReportType.TurnCompleted || type === ComputerReportType.TurnFailed) {
      const completion = turnIdData.parse(row.event.data);
      finished.add(completion.turnId);
    }
    if (type !== ConversationEventType.TurnStopRequested)
      continue;
    const stop = agentTurnStopRequestedDataSchema.parse(row.event.data);
    if ('reason' in stop && !stops.has(stop.turnId))
      stops.set(stop.turnId, stop);
  }
  for (const turnId of finished)
    stops.delete(turnId);
  return [...stops.values()];
}
