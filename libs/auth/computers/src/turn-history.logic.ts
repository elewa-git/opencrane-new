/** @file Record when turns start and close, and which threads they use. */
import type { z } from 'zod';
import type { StoredEvent } from '@opencrane/event-store/contract';
import type {
  computerTurnStartedDataSchema as startDetails, computerTurnClosedDataSchema as closeDetails,
} from '@opencrane/events-computers-turns';
import { TurnExecutionMode } from '@opencrane/events-conversations-turns/fields';

import type { ComputerSummary, TurnSummary } from './models/computer-summary.model.ts';

const distinctValueLimit = 2;

/** Retain the first close and release the memory reserved for pending commands. */
export function addClose(summary: ComputerSummary, row: StoredEvent,
  details: z.infer<typeof closeDetails>)
{
  const previous = summary.turns.get(details.turnId);
  if (previous?.firstClose)
    return;
  summary.startCommandCount -= previous?.startCommandKeys?.size ?? 0;
  const firstClose: NonNullable<TurnSummary['firstClose']> = {
    sequence: row.sequence, status: details.status,
  };
  const closedTurn: TurnSummary = { hasStart: previous?.hasStart ?? false, firstClose };
  if ('budgetStopId' in details && details.budgetStopId) {
    firstClose.budgetStopId = details.budgetStopId;
  }
  summary.turns.set(details.turnId, closedTurn);
}
/** Track each distinct start and remember when the thread required restricted access. */
export function addStart(summary: ComputerSummary, row: StoredEvent,
  details: z.infer<typeof startDetails>)
{
  let turn = summary.turns.get(details.turnId);
  if (!turn) {
    turn = { hasStart: true, firstClose: undefined, firstStart: row,
      startCommandKeys: new Set<string>() };
    summary.turns.set(details.turnId, turn);
  }
  turn.hasStart = true;
  if (!turn.firstClose) {
    turn.lastStartExecutionMode = details.executionMode;
    const principal = row.event.principal;
    const commandKey = JSON.stringify([
      principal?.kind, principal?.id, row.event.commandId,
    ]);
    if (turn.startCommandKeys && !turn.startCommandKeys.has(commandKey)) {
      turn.startCommandKeys.add(commandKey);
      summary.startCommandCount++;
    }
  }
  let thread = summary.threads.get(details.threadId);
  if (!thread) {
    thread = {
      owners: new Set<string>(),
      startedTurnIds: new Set<string>(),
      restrictedTurnIds: new Set<string>(),
    };
    summary.threads.set(details.threadId, thread);
  }
  addDistinct(thread.owners, JSON.stringify([details.requesterId, details.conversationId]));
  addDistinct(thread.startedTurnIds, details.turnId);
  if (details.executionMode === TurnExecutionMode.Restricted)
    addDistinct(thread.restrictedTurnIds, details.turnId);
}
/** Keep only enough distinct values to detect conflicting identities. */
function addDistinct(values: Set<string>, value: string)
{
  // Keep two values: they answer whether any value differs from the one being checked.
  if (values.size < distinctValueLimit)
    values.add(value);
}
