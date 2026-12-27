/** @file Track preparing and running turns without crossing conversations. */

import { memoryPolicyServerId } from '@opencrane/events-memory-recall/server';
import type { Turn } from '../input/turn-frame.types.ts';
import type { TurnRunnerState } from './runner.types.ts';

/** Check whether this turn carries a Memory tool server. */
export function carriesMemoryTools(input: Turn)
{
  for (const server of input.tools ?? []) {
    if (server.serverId === memoryPolicyServerId)
      return true;
  }
  return false;
}

/** Look for a turn in the supplied active work. */
export function containsTurn(turns: Iterable<Turn>, turnId: string)
{
  for (const turn of turns) {
    if (turn.id === turnId) {
      return true;
    }
  }
  return false;
}

/** Find the matching turn without crossing conversation boundaries. */
export function findTurn(state: TurnRunnerState, turnId: string, conversationId: string)
{
  const preparingTurn = state.preparing.get(conversationId);
  if (preparingTurn?.id === turnId) {
    return preparingTurn;
  }
  const runningTurns = state.running.values();
  for (const runningTurn of runningTurns) {
    if (runningTurn.id === turnId && runningTurn.conversationId === conversationId) {
      return runningTurn;
    }
  }
  return undefined;
}

/** Remove the turn from the runner's active work. */
export function deleteTurn(state: TurnRunnerState, turnId: string)
{
  for (const [conversationId, turn] of state.preparing) {
    if (turn.id === turnId) {
      state.preparing.delete(conversationId);
    }
  }
  for (const [threadId, turn] of state.running) {
    if (turn.id === turnId) {
      state.running.delete(threadId);
    }
  }
}
