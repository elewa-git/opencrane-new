/**
 * @file Record why a turn was refused when a spending cap stopped it.
 *
 * The bridge calls this when a computer reconnects, so a refusal survives even if the server
 * stopped before saving it.
 */
import { z } from 'zod';

import { serverEvent } from '@opencrane/event-store-commands/server-event';
import { sha256HexOfJson } from '@opencrane/events-digest';
import { computerSummary } from '@opencrane/auth-computers/summary';
import type { ComputerSummary } from '@opencrane/auth-computers/models/computer-summary';
import { readEventAt } from '@opencrane/event-store-reads-positions/at';
import { readStreamSummary } from '@opencrane/event-store-reads-summary';
import type { EventStore } from '@opencrane/event-store/jetstream';
import { computerTurnClosedDataSchema } from '@opencrane/events-computers-turns';
import {
  budgetExhausted, DecisionEventType, DecisionOutcome, DecisionRoute,
} from '@opencrane/events-decisions';
import { decisionRecordedDataSchema } from '@opencrane/events-decisions/recorded';
import { PrincipalKind } from '@opencrane/events-envelope';
import type { EventEnvelope } from '@opencrane/events-envelope/types';
import { readChatFacts } from '@opencrane/conversations-history-summary';

type RefusedTurn = {
  silo: string; assistantId: string; conversationId: string; turnId: string; stopId: string;
};
type RecoveryControl = { signal: AbortSignal; deadline: number };

/** Respect cancellation and the caller's deadline during budget report recovery. */
function requireRecoveryLive(control?: RecoveryControl) {
  if (control?.signal.aborted || performance.now() >= (control?.deadline ?? Infinity)) {
    throw new Error('Bridge report recovery cancelled');
  }
}

/** Find the first saved computer closure for each turn stopped by its budget. */
function budgetClosePositions(summary: ComputerSummary) {
  const positions: number[] = [];
  for (const turn of summary.turns.values()) {
    if (turn.firstClose?.budgetStopId) positions.push(turn.firstClose.sequence);
  }
  return positions;
}

/** Recover saved refusals even when a restarted computer has no reports left to replay. */
export async function recoverBudgetRefusals(store: EventStore, silo: string,
  assistantId: string, control?: RecoveryControl) {
  requireRecoveryLive(control);
  const subject = `computer-${assistantId}`;
  const deadline = Math.min(performance.now() + 10_000, control?.deadline ?? Infinity);
  const positions = await readStreamSummary(store, silo, subject,
    computerSummary, deadline, budgetClosePositions);
  requireRecoveryLive(control);
  for (const position of positions) {
    requireRecoveryLive(control);
    const saved = await readEventAt(store, subject, position, deadline);
    requireRecoveryLive(control);
    if (!saved || saved.event.silo !== silo || saved.event.type !== 'computer.turn_closed') {
      throw new Error('Saved budget close unavailable');
    }
    const close = computerTurnClosedDataSchema.parse(saved.event.data);
    if (close.task !== 'chat_turn' || !close.budgetStopId ||
        close.assistantId !== assistantId || close.status !== 'failed') {
      throw new Error('Saved budget close mismatch');
    }
    const refused = { silo, assistantId, conversationId: close.conversationId,
      turnId: close.turnId, stopId: close.budgetStopId };
    await recordBudgetRefusal(store, refused, control);
  }
}

/** Save the admission refusal before the bridge acknowledges it, without reserving money. */
export async function recordBudgetRefusal(store: EventStore, turn: RefusedTurn,
  control?: RecoveryControl)
{
  requireRecoveryLive(control);
  const readDeadline = Math.min(performance.now() + 10_000, control?.deadline ?? Infinity);
  const facts = await readChatFacts(store, turn.silo, turn.conversationId, turn.turnId,
    undefined, undefined, readDeadline);
  requireRecoveryLive(control);
  const requesterId = z.string().parse(facts.message?.authorId);
  const identity = ['budget-turn-refusal', turn.silo, turn.conversationId, turn.turnId];
  const id = sha256HexOfJson(identity);
  const context = { ...turn, requesterId };
  const decision = {
    requestId: id, requesterId, assistantId: turn.assistantId,
    conversationId: turn.conversationId, turnId: turn.turnId,
    route: DecisionRoute.Model, outcome: DecisionOutcome.Deny, reason: budgetExhausted,
    contextDigest: sha256HexOfJson(context),
  };
  const data = decisionRecordedDataSchema.parse(decision);
  const event: EventEnvelope = serverEvent({
    id, commandId: id, type: DecisionEventType.Recorded, subject: `decision-${id}`, silo: turn.silo,
    principal: { kind: PrincipalKind.System, id: 'turn-lifecycle' },
    data,
  });
  // Use one stream per refused turn so reconnects remain idempotent after NATS deduplication expires.
  const command = { event, expectedSequence: 0, historyChecked: true as const,
    ...(control ? { signal: control.signal, deadline: control.deadline } : {}) };
  const result = await store.append(command);
  requireRecoveryLive(control);
  if (result.status === 'appended')
    return;
  if (result.status !== 'conflict')
    throw new Error('Budget refusal save unavailable');
  const deadline = Math.min(performance.now() + 10_000, control?.deadline ?? Infinity);
  const position = await store.head(event.subject, deadline);
  requireRecoveryLive(control);
  const saved = await readEventAt(store, event.subject, position, deadline);
  requireRecoveryLive(control);
  if (saved?.event.id !== id || saved.event.silo !== turn.silo ||
      saved.event.type !== event.type ||
      decisionRecordedDataSchema.parse(saved.event.data).contextDigest !== data.contextDigest) {
    throw new Error('Budget refusal record conflict');
  }
}
