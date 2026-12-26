/** @file Resend saved spending stops until the Computer acknowledges their effect. */
import { stopFrame } from '@opencrane/conversations-frames';
import type { BudgetStop } from '@opencrane/models/pending-budget-stops';
import type { WebSocket } from 'ws';

type StopLink = {
  socket: Pick<WebSocket, 'send'>;
  sentStops: Map<string, number>;
};

/** Retry a saved stop after a second if the computer has yet to finish the turn. */
export function sendBudgetStops(link: StopLink, stops: BudgetStop[])
{
  for (const stop of stops) {
    const previous = link.sentStops.get(stop.turnId);
    const now = performance.now();
    if (previous !== undefined && now - previous < 1000)
      continue;
    // Retry without a new event: a sent frame does not prove the computer stopped.
    const frame = { type: stopFrame, turnId: stop.turnId, conversationId: stop.conversationId,
      reason: stop.reason, stopId: stop.stopId };
    link.socket.send(JSON.stringify(frame));
    link.sentStops.set(stop.turnId, now);
  }
}
