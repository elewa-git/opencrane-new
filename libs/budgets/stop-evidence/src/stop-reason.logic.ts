/** @file Check that a saved event supports the reason given for stopping a run. */
import type { EventEnvelope } from '@opencrane/events-envelope/types';
import { data } from '@opencrane/events-envelope/fields';
import { BudgetSourceStopReason } from '@opencrane/events-budgets/roots';

import type { Root, RootStopReason, StopEvidence } from './models/root-stop.model.ts';
import { isLifecycleProhibition } from './routine-run.logic.ts';

/** Check that the stopped routine was paying for this root. */
function matchesRoutineStop(root: Root, source: StopEvidence) {
  const routine = source.routine;
  const run = routine?.activeRun;
  // Validate repeated completions and the Stop against their original runs while reading history.
  // Match that frozen run to the allocated budget root through its turn and people.
  const prohibited = isLifecycleProhibition(source.event) ||
    (source.event.type === 'routine.run_stop_requested' && routine?.stopRequested === true);
  return prohibited &&
    run !== null && run !== undefined && matchesTurn(root, run) &&
    run.definition.ownerId === root.requesterId &&
    run.definition.assistantId === root.assistantId &&
    run.definition.payingGroupId === root.payingGroupId;
}

/** Match the turn recorded when the root was opened. */
function matchesTurn(root: Root, fields: Record<string, unknown>) {
  return fields['conversationId'] === root.conversationId && fields['turnId'] === root.turnId;
}
/** Confirm that the requester stopped the same turn. */
function matchesRequesterStop(root: Root, event: EventEnvelope) {
  const fields = data(event);
  return event.subject === `conversation-${root.conversationId}` &&
    event.type === 'agent.turn_stop_requested' && matchesTurn(root, fields) &&
    fields['requestedBy'] === root.requesterId;
}
/** Recognise a terminal event for the turn using this root. */
function matchesTurnEnd(root: Root, event: EventEnvelope) {
  const fields = data(event);
  if (!matchesTurn(root, fields)) return false;
  if (event.type === 'computer.turn_closed') {
    return event.subject === `computer-${root.assistantId}` && fields['task'] === 'chat_turn' &&
      fields['assistantId'] === root.assistantId && fields['computerId'] === root.computerId &&
      fields['requesterId'] === root.requesterId;
  }
  return event.subject === `conversation-${root.conversationId}` &&
    (event.type === 'agent.turn_completed' || event.type === 'agent.turn_failed');
}
/** Check whether access was withdrawn from a participant in this root. */
function matchesAccessLoss(root: Root, event: EventEnvelope) {
  const fields = data(event);
  if (event.type === 'member.removed') {
    return event.subject === `member-${root.requesterId}` && fields['memberId'] === root.requesterId;
  }
  if (event.subject !== `participation-${root.conversationId}` ||
      fields['conversationId'] !== root.conversationId) {
    return false;
  }
  return event.type === 'conversation.closed' ||
    (event.type === 'participant.removed' && fields['participantId'] === root.requesterId);
}
/** Require the kind of evidence appropriate to the requested stop. */
export function matchesReason(root: Root, reason: RootStopReason, source: StopEvidence)
{
  const event = source.event;
  switch (reason) {
    case BudgetSourceStopReason.RequesterStop: return matchesRequesterStop(root, event);
    case BudgetSourceStopReason.TurnEnded: return matchesTurnEnd(root, event);
    case BudgetSourceStopReason.AccessRevoked: return matchesAccessLoss(root, event);
    case BudgetSourceStopReason.RoutineStop: return matchesRoutineStop(root, source);
    default: return false;
  }
}
