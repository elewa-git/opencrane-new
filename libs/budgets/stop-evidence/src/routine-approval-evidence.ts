/**
 * @file Prove from saved events that an approval ended a routine run.
 *
 * A routine stops when its owner rejects a tool request or lets it expire. Before spending on the
 * run is closed, this code follows the request back through the events that led to it. Any gap or
 * mismatch refuses the evidence.
 */
import { isDeepStrictEqual } from 'node:util';
import { readEventAt } from '@opencrane/event-store-reads-positions/at';
import type { EventStore } from '@opencrane/event-store/jetstream';
import type { StoredEvent } from '@opencrane/event-store/contract';
import { approvalUsedDataSchema } from '@opencrane/events-tools-approvals/decision';
import { budgetRootAllowanceSetDataSchema } from '@opencrane/events-budgets/roots';
import { conversationCreatedDataSchema } from '@opencrane/events-conversations-membership';
import { toolApprovalRequestedDataSchema } from '@opencrane/events-tools-approval-requests';
import type { RoutineState } from '@opencrane/events-routines-state/models/routine-state';
import { toolDispatchRecordedDataSchema } from '@opencrane/events-tools-calls/dispatch';
import { data } from '@opencrane/events-envelope/fields';
import { history } from '@opencrane/event-store/event-history';

import {
  ownerDecision, refuse, requireCreation, requireModelsSource, requireRequest, requireRow,
  requireRun, terminalReason,
} from './approval-evidence.logic.ts';
import type { Cause, Request, Run } from './models/approval-evidence.model.ts';

/**
 * Check that the conversation was prepared for this run. Return its position so the spending limit
 * can be shown to come later.
 */
async function requirePreparation(store: EventStore, state: RoutineState, run: Run,
  claimPosition: number, deadline: number) {
  const subject = `conversation-${run.conversationId}`;
  const rows = await history(store, subject, state.silo, deadline);
  /** Find the event that opened the conversation. */
  function creation(row: StoredEvent) {
    return row.event.type === 'conversation.created';
  }
  const creations = rows.filter(creation);
  const row = requireRow(creations[0], state.silo, subject);
  const created = conversationCreatedDataSchema.parse(row.event.data);
  requireCreation(row, run, creations.length);
  if (!('routinePreparation' in created) || !created.routinePreparation ||
      created.mode !== 'agent_session' ||
      created.createdBy !== run.definition.ownerId ||
      created.conversationId !== run.conversationId ||
      created.assistantId !== run.definition.assistantId ||
      created.payingGroupId !== run.definition.payingGroupId) {
    return refuse();
  }
  const marker = created.routinePreparation;
  const claimSubject = `routine-${state.routineId}`;
  const claim = await readEventAt(store, claimSubject, claimPosition, deadline);
  if (!claim || marker.routineId !== state.routineId ||
      marker.occurrenceId !== run.occurrenceId || marker.claimPosition !== claimPosition ||
      marker.claimId !== claim.event.id || row.sequence <= claimPosition ||
      !isDeepStrictEqual(claim.event.data, run)) {
    return refuse();
  }
  return row.sequence;
}
/** Check that the run received its spending limit after preparation and before the tool request. */
async function requireAllocation(store: EventStore, state: RoutineState, run: Run,
  preparationPosition: number, requestPosition: number, deadline: number) {
  const admission = state.activation?.admission;
  if (!admission || admission.position <= preparationPosition ||
      admission.position >= requestPosition) {
    return refuse();
  }
  const subject = `budget-${state.silo}`;
  const saved = await readEventAt(store, subject, admission.position, deadline);
  const row = requireRow(saved, state.silo, subject);
  requireModelsSource(row, 'budget.root_allowance_set');
  const root = budgetRootAllowanceSetDataSchema.parse(row.event.data);
  if (row.event.id !== admission.eventId || !root.preparationDigest ||
      root.conversationId !== run.conversationId || root.turnId !== run.turnId ||
      root.requesterId !== run.definition.ownerId || root.assistantId !== run.definition.assistantId ||
      root.payingGroupId !== run.definition.payingGroupId) {
    return refuse();
  }
}

/**
 * Require proof that an approved request never reached the tool. Only then could it be retried or
 * allowed to expire.
 */
async function requireUnsent(store: EventStore, used: StoredEvent, next: StoredEvent,
  request: Request, deadline: number) {
  const { permitId } = approvalUsedDataSchema.parse(used.event.data);
  const subject = `decision-${permitId}`;
  const rows = await history(store, subject, used.event.silo, deadline);
  let observation: StoredEvent | undefined;
  for (const row of rows) {
    if (row.sequence >= next.sequence) {
      break;
    }
    observation = row;
  }
  const saved = requireRow(observation, used.event.silo, subject);
  requireModelsSource(saved, 'tool.dispatch_recorded');
  const dispatch = toolDispatchRecordedDataSchema.parse(saved.event.data);
  const provedUnsent = dispatch.evidence === 'connection_refused' ||
    dispatch.evidence === 'adapter_dispatch_refused';
  if (saved.sequence <= used.sequence || dispatch.approvalId !== request.approvalId ||
      dispatch.requestId !== permitId || dispatch.conversationId !== request.conversationId ||
      dispatch.turnId !== request.turnId || dispatch.serverId !== request.serverId ||
      dispatch.toolName !== request.tool || dispatch.outcome !== 'not_dispatched' || !provedUnsent) {
    return refuse();
  }
}

/** Check that one approval step may follow the step before it. */
async function requireChange(store: EventStore, previous: StoredEvent, row: StoredEvent,
  request: Request, deadline: number) {
  const event = row.event;
  const previousType = previous.event.type;
  if (event.type === 'approval.decided' && previousType === 'tool.approval_requested' &&
      ownerDecision(row, request.requesterId, 'approved')) {
    return;
  }
  if (event.type === 'approval.used' &&
      (previousType === 'approval.decided' || previousType === 'approval.retry_requested')) {
    requireModelsSource(row, 'approval.used');
    return;
  }
  if (event.type === 'approval.retry_requested' && previousType === 'approval.used' &&
      event.source === 'opencrane-server' && event.principal?.kind === 'human' &&
      event.principal.id === request.requesterId) {
    await requireUnsent(store, previous, row, request, deadline);
    return;
  }
  return refuse();
}

/**
 * Follow every step from the request to the final event and refuse a gap, a skipped step or a
 * repeat.
 */
async function requireTerminal(store: EventStore, rows: StoredEvent[], source: StoredEvent,
  request: Request, deadline: number) {
  let previous = rows[0]!;
  for (const saved of rows.slice(1)) {
    const row = requireRow(saved, source.event.silo, source.event.subject);
    if (row.sequence <= previous.sequence ||
        data(row.event)['approvalId'] !== request.approvalId) {
      return refuse();
    }
    if (row.sequence === source.sequence && row.event.id === source.event.id) {
      if (source.event.type !== 'approval.expired' &&
          previous.event.type !== 'tool.approval_requested') {
        return refuse();
      }
      if (previous.event.type === 'approval.used') {
        // Verify that expiry was permitted then. Never authorise another attempt.
        await requireUnsent(store, previous, row, request, deadline);
      }
      return;
    }
    if (row.sequence >= source.sequence) {
      return refuse();
    }
    await requireChange(store, previous, row, request, deadline);
    previous = row;
  }
  return refuse();
}

/** Read saved terminal evidence without expiring a card or opening its encrypted review. */
export async function readRoutineApproval(store: EventStore, previous: RoutineState | undefined,
  cause: Cause, claimPosition: number, deadline: number) {
  const { state, run } = requireRun(previous);
  const source = await store.readEvent(cause.position, deadline);
  requireRow(source, state.silo, source.event.subject);
  if (source.sequence !== cause.position || source.event.id !== cause.eventId) {
    return refuse();
  }
  const rows = await history(store, source.event.subject, state.silo, deadline);
  const requested = rows[0];
  if (!requested || requested.event.type !== 'tool.approval_requested') {
    return refuse();
  }
  const request = toolApprovalRequestedDataSchema.parse(requested.event.data);
  const subject = `approval-${request.approvalId}`;
  requireRow(requested, state.silo, subject);
  const terminal = requireRow(source, state.silo, subject);
  requireRequest(requested, terminal, run, request);
  await requireTerminal(store, rows, source, request, deadline);
  const reason = terminalReason(terminal, run.definition.ownerId, request.expiresAt);
  const prepared = await requirePreparation(store, state, run, claimPosition, deadline);
  await requireAllocation(store, state, run, prepared, requested.sequence, deadline);
  return reason;
}
