/** @file Check each saved approval record against the routine run and the people involved. */
import { isDeepStrictEqual } from 'node:util';
import type { StoredEvent } from '@opencrane/event-store/contract';
import {
  approvalDecidedDataSchema, type ApprovalChoice, ApprovalEventType,
} from '@opencrane/events-tools-approvals/decision';
import type { RoutineState } from '@opencrane/events-routines-state/models/routine-state';
import { parseEventByType } from '@opencrane/events/parse';
import { data } from '@opencrane/events-envelope/fields';
import { EventSource, PrincipalKind } from '@opencrane/events-envelope';
import { RoutineStatus } from '@opencrane/events-routines-state/models/routine-state';

import type { Request, Run } from './models/approval-evidence.model.ts';

/** Reject the evidence with one message, so a caller cannot learn which check failed. */
export function refuse(): never
{
  throw new Error('Routine approval evidence refused');
}
/** Reject a missing or invalid event, or one saved for another silo or stream. */
export function requireRow(row: StoredEvent | undefined, silo: string, subject: string)
{
  if (!row || !parseEventByType(row.event).success ||
      row.event.silo !== silo || row.event.subject !== subject) {
    return refuse();
  }
  return row;
}
/**
 * Recognise a decision made on the server by the routine's owner. Nobody else can approve or
 * reject for them.
 */
export function ownerDecision(row: StoredEvent, ownerId: string,
  decision: typeof ApprovalChoice[keyof typeof ApprovalChoice])
{
  const event = row.event;
  if (event.type !== ApprovalEventType.Decided || event.source !== EventSource.Server ||
      event.principal?.kind !== PrincipalKind.Human || event.principal.id !== ownerId) {
    return false;
  }
  const saved = approvalDecidedDataSchema.parse(event.data);
  return saved.decision === decision && saved.decidedBy === ownerId;
}
/** Work out whether the request expired or was rejected. Any other final event is refused. */
export function terminalReason(row: StoredEvent, ownerId: string, expiresAt: string)
{
  const event = row.event;
  const at = Date.parse(event.time);
  const expiry = Date.parse(expiresAt);
  if (event.type === ApprovalEventType.Expired && at >= expiry && event.source === EventSource.Models &&
      event.principal?.kind === PrincipalKind.System && event.principal.id === EventSource.Models) {
    return 'approval_expired';
  }
  // Keep a saved rejection valid if publication crossed the expiry boundary.
  if (ownerDecision(row, ownerId, 'rejected')) {
    return 'approval_denied';
  }
  return refuse();
}
/** Accept only an event of this type that the Models service recorded itself. */
export function requireModelsSource(row: StoredEvent, type: string)
{
  const event = row.event;
  if (event.type !== type || event.source !== EventSource.Models ||
      event.principal?.kind !== PrincipalKind.System || event.principal.id !== EventSource.Models) {
    return refuse();
  }
}
/** Require one conversation, created for this run by its owner through the server. */
export function requireCreation(row: StoredEvent, run: Run, count: number)
{
  const expectedId = `routine-session-create-${run.occurrenceId}`;
  const event = row.event;
  if (count !== 1 || event.source !== EventSource.Server || event.id !== expectedId ||
      event.commandId !== expectedId || event.principal?.kind !== PrincipalKind.Human ||
      event.principal.id !== run.definition.ownerId ||
      run.conversationId !== `routine-session-${run.occurrenceId}`) {
    return refuse();
  }
}

/**
 * Require an active run that still matches the routine's saved settings and has not been stopped.
 */
export function requireRun(state: RoutineState | undefined)
{
  const run = state?.activeRun;
  if (!state || !run || !state.definition || state.status !== RoutineStatus.Active || state.stopRequested ||
      state.definition.definitionRevision !== run.definitionRevision ||
      state.definition.scheduleRevision !== run.scheduleRevision ||
      state.definition.controlRevision !== run.controlRevision ||
      !isDeepStrictEqual(state.definition.definition, run.definition)) {
    return refuse();
  }
  return { state, run };
}

/** Match the tool request to the people and turn of this run, and check its approval deadline. */
export function requireRequest(requested: StoredEvent, terminal: StoredEvent, run: Run,
  request: Request)
{
  requireModelsSource(requested, 'tool.approval_requested');
  const ended = data(terminal.event);
  // Allow the request timestamp to follow the start of the hold, as the Ask writer does.
  const remainingHoldMs = Date.parse(request.expiresAt) - Date.parse(requested.event.time);
  if (ended['approvalId'] !== request.approvalId ||
      request.requesterId !== run.definition.ownerId ||
      request.assistantId !== run.definition.assistantId ||
      request.conversationId !== run.conversationId || request.turnId !== run.turnId ||
      remainingHoldMs <= 0 || remainingHoldMs > 900_000 ||
      Date.parse(terminal.event.time) < Date.parse(requested.event.time)) {
    return refuse();
  }
}
