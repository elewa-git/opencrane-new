/** @file Work out who controls a computer and which open turns a request would pause. */
import type { ComputerSummary } from '@opencrane/auth-computers/models/computer-summary';
import type { StoredEvent } from '@opencrane/event-store/contract';

import { turnOwnerSchema } from './control-request.schema.ts';
import { RequesterOnly, requesterOnlyMessage } from './takeover-errors.ts';

/** Copy the current control state and collect turns that have not finished. */
export function takeComputer(summary: ComputerSummary, sequence: number)
{
  const openTurns: { turnId: string; row: StoredEvent }[] = [];
  for (const [turnId, turn] of summary.turns) {
    if (turn.firstStart && !turn.firstClose) {
      const open = { turnId, row: turn.firstStart };
      openTurns.push(open);
    }
  }
  return { control: structuredClone(summary.control), lifecycle: summary.lifecycle,
    openTurns, sequence };
}

/** Identify the open turns to pause without taking over another member’s work. */
export function affectedTurns(facts: ReturnType<typeof takeComputer>, memberId: string,
  conversationId: string)
{
  const affectedTurnIds: string[] = [];
  for (const turn of facts.openTurns) {
    const details = turnOwnerSchema.parse(turn.row.event.data);
    if (details.conversationId === conversationId && details.requesterId !== memberId) {
      throw new RequesterOnly(requesterOnlyMessage);
    }
    affectedTurnIds.push(turn.turnId);
  }
  return affectedTurnIds;
}
