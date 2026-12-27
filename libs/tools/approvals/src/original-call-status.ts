/** @file Check the original decision, dispatch and live computer before offering a retry. */
import { z } from 'zod';

import { history } from '@opencrane/event-store/event-history';
import type { EventStore } from '@opencrane/event-store/jetstream';
import type { StoredEvent } from '@opencrane/event-store/contract';
import { EventSource } from '@opencrane/events-envelope';
import { computerTurnStartedDataSchema } from '@opencrane/events-computers-turns';
import { decisionRecordedDataSchema } from '@opencrane/events-decisions/recorded';
import { DecisionEventType, DecisionOutcome, DecisionRoute } from '@opencrane/events-decisions';
import {
  ToolDispatchEvidence,
  ToolDispatchOutcome,
  toolDispatchRecordedDataSchema,
} from '@opencrane/events-tools-calls/dispatch';
import { activityReadOptions, approvalActivity } from '@opencrane/models-decisions-activity';
import { invalidatesApproval } from '@opencrane/tools-approval-withdrawal/invalidation';
import { readApproval } from '@opencrane/tools-approval-decisions';
import { utcInstant } from '@opencrane/tools-approval-record';
import { approvalCardsSchema } from '@opencrane/protocol-tools-approvals';
import { CallRetry } from '@opencrane/protocol-tools-call-status/retry';
import type { OriginalCallStatus } from '@opencrane/protocol-tools-call-status/types';

import type { ApprovalHistory, ApprovalReadOptions, RetainedCall } from './requests.types.ts';

const cardStates = approvalCardsSchema.element.shape.state.enum;
const finalStates: ReadonlySet<Approval['state']> = new Set([
  cardStates.denied, cardStates.expired, cardStates.cancelled,
]);
const permitIdSchema = toolDispatchRecordedDataSchema.shape.requestId;
const integer = z.int();
const readyComputer = z.object({
  computerId: z.string(),
  generation: integer.positive(),
});
const maximumReceiptAgeMs = 5_000;
const approvalReadTimeoutMs = 10_000;

type Approval = Awaited<ReturnType<typeof readApproval>>;

type RequestBinding = {
  approvalId: string;
  conversationId: string;
  turnId: string;
  serverId: string;
  requesterId: string;
  assistantId: string;
};

/** Require a saved permission for this exact request before trusting a dispatch result. */
function matchingDecision(row: StoredEvent, request: RequestBinding, permitId: string)
{
  if (row.event.type !== DecisionEventType.Recorded || row.event.source !== EventSource.Models)
    return false;
  const parsed = decisionRecordedDataSchema.safeParse(row.event.data);
  if (!parsed.success)
    return false;
  const decision = parsed.data;
  return decision.requestId === permitId &&
    decision.logicalRequestId === request.approvalId &&
    decision.conversationId === request.conversationId &&
    decision.turnId === request.turnId && decision.serverId === request.serverId &&
    decision.requesterId === request.requesterId &&
    decision.assistantId === request.assistantId &&
    decision.route === DecisionRoute.Mcp && decision.outcome === DecisionOutcome.Allow &&
    row.event.correlation.approval === request.approvalId;
}

/** Match the recorded dispatch to its original permit, turn and tool server. */
function matchingObservation(row: StoredEvent, request: RequestBinding, permitId: string)
{
  if (row.event.type !== DecisionEventType.ToolDispatchRecorded ||
    row.event.source !== EventSource.Models ||
      row.event.subject !== `decision-${permitId}`)
    return false;
  const parsed = toolDispatchRecordedDataSchema.safeParse(row.event.data);
  if (!parsed.success)
    return false;
  const observed = parsed.data;
  return observed.approvalId === request.approvalId &&
    observed.logicalRequestId === request.approvalId && observed.requestId === permitId &&
    observed.conversationId === request.conversationId && observed.turnId === request.turnId &&
    observed.serverId === request.serverId;
}

/** Keep the attempt visible even when its outcome cannot be verified. */
async function savedAttempt(store: EventStore, silo: string,
  request: RequestBinding,
  use: Approval['uses'][number], deadline: number)
{
  const attempt: OriginalCallStatus['attempts'][number] = {
    requestId: use.permitId, usedAt: use.usedAt,
  };
  if (!permitIdSchema.safeParse(use.permitId).success)
    return { attempt };
  const rows = await history(store, `decision-${use.permitId}`, silo, deadline);
  const decision = rows[0];
  /** Ignore any dispatch record that predates the matching decision. */
  function isObservation(row: StoredEvent)
  {
    if (!decision || row.sequence <= decision.sequence)
      return false;
    return matchingObservation(row, request, use.permitId);
  }
  const validDecision = decision && matchingDecision(decision, request, use.permitId);
  const observation = validDecision ? rows.find(isObservation) : undefined;
  let callId: string | undefined;
  if (observation && decision) {
    const data = toolDispatchRecordedDataSchema.parse(observation.event.data);
    const decisionData = decisionRecordedDataSchema.parse(decision.event.data);
    if (decisionData.callId === data.callId) {
      callId = data.callId;
      attempt.startedAt = utcInstant(data.startedAt);
      attempt.observedAt = utcInstant(observation.event.time);
      attempt.outcome = data.outcome;
      attempt.evidence = data.evidence;
    }
  }
  return { attempt, callId };
}

/** Only two recorded refusals show that the service never received the call. */
export function provedUnsent(attempt: OriginalCallStatus['attempts'][number] | undefined): boolean
{
  if (attempt?.outcome !== ToolDispatchOutcome.NotDispatched)
    return false;

  return attempt.evidence === ToolDispatchEvidence.ConnectionRefused ||
    attempt.evidence === ToolDispatchEvidence.AdapterDispatchRefused;
}

/** Match the chat turn to the computer that started it. */
function originalComputer(activity: Awaited<ReturnType<typeof approvalActivity>>)
{
  const started = computerTurnStartedDataSchema.safeParse(
    activity.computer.firstStart?.event.data);
  const ready = readyComputer.safeParse(activity.computer.lifecycle?.event.data);
  if (!started.success || !ready.success || started.data.task !== 'chat_turn' ||
      started.data.computerId !== ready.data.computerId)
    return undefined;
  return ready.data;
}

/** Treat a replacement computer, closed turn or later invalidation as final. */
function liveOriginalCall(current: Awaited<ReturnType<typeof readApproval>>,
  activity: Awaited<ReturnType<typeof approvalActivity>>, now: Date)
{
  if (current.invalidation ||
      finalStates.has(current.state) ||
      Date.parse(current.request.expiresAt) <= now.getTime())
    return false;
  if (!activity.computer.firstStart || activity.computer.firstClose ||
      activity.computer.lifecycle?.event.type !== 'computer.ready')
    return false;
  // Treat a ready record after the original start as a replacement computer run.
  if (activity.computer.lifecycle.sequence > activity.computer.firstStart.sequence)
    return false;
  /** Ignore conversation events recorded before the approval request. */
  function endsOriginalCall(row: StoredEvent)
  {
    return row.sequence > current.requestPosition &&
      invalidatesApproval(row.event, current.request.turnId);
  }
  if (activity.conversation.some(endsOriginalCall))
    return false;
  return true;
}

/** Require a current reply from the same computer holding the exact call. */
function matchingRetainedCall(retained: RetainedCall | undefined,
  request: Approval['request'],
  callId: string | undefined, computer: ReturnType<typeof originalComputer>,
  now: Date)
{
  if (!retained || !computer || !callId)
    return false;
  if (retained.approvalId !== request.approvalId || retained.turnId !== request.turnId ||
      retained.callId !== callId || retained.conversationId !== request.conversationId ||
      retained.serverId !== request.serverId ||
      retained.connectionId !== request.connectionId ||
      retained.toolName !== request.tool || retained.computerId !== computer.computerId ||
      retained.generation !== computer.generation)
    return false;
  const expiresAt = Date.parse(retained.expiresAt);
  return expiresAt > now.getTime() && expiresAt <= now.getTime() + maximumReceiptAgeMs;
}

/** Read saved attempts and turn activity before Server checks current access. */
export async function readOriginalCallStatus(
  source: ApprovalHistory,
  logicalRequestId: string,
  retained: RetainedCall | undefined,
  value: ApprovalReadOptions = performance.now() + approvalReadTimeoutMs,
  now?: Date,
)
{
  const { store, silo } = source;
  const options = activityReadOptions(value);
  const deadline = options.deadline;
  // Read saved work before the caller's final access check. This read never writes.
  const readOptions = { ...options, ...(now ? { now } : {}), deferInvalidation: true };
  const current = await readApproval(store, silo, logicalRequestId,
    readOptions);
  const request = current.request;
  if (request.approvalId !== logicalRequestId)
    throw new Error('Call unavailable');
  if (!current.requestedAt)
    throw new Error('Call date unavailable');
  const attempts: OriginalCallStatus['attempts'] = [];
  let lastCallId: string | undefined;
  for (const use of current.uses) {
    const saved = await savedAttempt(store, silo, request, use, deadline);
    attempts.push(saved.attempt);
    lastCallId = saved.callId;
  }
  const activity = await approvalActivity(store, silo, request.assistantId,
    request.conversationId, request.turnId, options);
  const firstStart = computerTurnStartedDataSchema.safeParse(
    activity.computer.firstStart?.event.data);
  const retainedComputerId = firstStart.success ? firstStart.data.computerId : undefined;
  const checkedAt = now ?? new Date();
  /** Recheck eligibility at the time Server receives the live computer reply. */
  function retryWithRetained(
    signal: RetainedCall | undefined,
    verifiedAt: Date,
  ): OriginalCallStatus['retry']
  {
    if (!liveOriginalCall(current, activity, verifiedAt))
      return CallRetry.Ended;

    const last = attempts.at(-1);
    if (current.state !== cardStates.outcome_unknown || attempts.length !== 1 || !provedUnsent(last))
      return CallRetry.Unknown;

    const computer = originalComputer(activity);
    if (!matchingRetainedCall(signal, current.request, lastCallId, computer, verifiedAt))
      return CallRetry.Unknown;

    return CallRetry.Eligible;
  }
  const status: OriginalCallStatus = {
    logicalRequestId, approvalId: request.approvalId, turnId: request.turnId,
    requesterId: request.requesterId, requestedAt: current.requestedAt,
    expiresAt: utcInstant(request.expiresAt), attempts,
    retry: retryWithRetained(retained, checkedAt),
  };
  if (current.decidedAt)
    status.decidedAt = current.decidedAt;
  if (current.endedAt)
    status.endedAt = current.endedAt;
  return { status, requestPosition: current.requestPosition,
    conversationId: request.conversationId, assistantId: request.assistantId,
    retainedComputerId, retryWithRetained };
}
