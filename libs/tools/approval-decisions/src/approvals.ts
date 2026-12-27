/** @file Bind a tool request to the member who can approve it and record each permit use. */

import { approvalMismatch, approvalUsed, DecisionOutcome } from '@opencrane/events-decisions';
import { serverEvent } from '@opencrane/event-store-commands/server-event';
import { sha256Hex } from '@opencrane/events-digest';
import { z } from 'zod';
import { approvalPersonalChoice } from '@opencrane/tools-personal-permissions';
import { toolApprovalRequestedDataSchema } from '@opencrane/events-tools-approval-requests';
import { toolDispatchRecordedDataSchema } from '@opencrane/events-tools-calls/dispatch';
import { principalSchema } from '@opencrane/events-envelope';
import type { EventEnvelope } from '@opencrane/events-envelope/types';
import type { AppendCommand, StoredEvent } from '@opencrane/event-store/contract';
import type { EventStore } from '@opencrane/event-store/jetstream';
import { ApprovalCancelReason } from '@opencrane/events-tools-approvals';
import { ApprovalEventType } from '@opencrane/events-tools-approvals/decision';
import type { ApprovalDecidedData } from '@opencrane/events-tools-approvals/decision-types';
import {
  approvalCardsSchema, approvalDecisionSchema, approvalReviewSchema, approvalStepUpRequired,
} from '@opencrane/protocol-tools-approvals';
import type { ApprovalCard, ApprovalDecision } from '@opencrane/protocol-tools-approvals/types';
import { envelope } from '@opencrane/event-store/model-event';
import { history } from '@opencrane/event-store/event-history';
import { approvalInvalidation, invalidatesApproval } from '@opencrane/tools-approval-withdrawal/invalidation';
import type { ApprovalConversationSnapshot, ApprovalInvalidationRead }
  from '@opencrane/tools-approval-withdrawal/types';
import { approvalPolicyChange } from '@opencrane/tools-approval-withdrawal/cancellation';
import { approvalRecord } from '@opencrane/tools-approval-record';
import { JsonKind, type JsonValue } from '@opencrane/events-json/types';
import type { mcpPolicy } from '@opencrane/tools-mcp-policy';
import type { DecisionConversationReader } from '@opencrane/models-decisions-conversation';

const states = approvalCardsSchema.element.shape.state.enum;
const choices = approvalDecisionSchema.shape.decision.enum;

type Request = z.infer<typeof toolApprovalRequestedDataSchema>;
type Policy = Awaited<ReturnType<typeof mcpPolicy>> & { dispatchBinding?: string };
type Binding = Pick<Request, 'requesterId' | 'conversationId' | 'turnId' | 'assistantId' | 'serverId' | 'connectionId'>;
type FreshAuthority = (() => Promise<void>) & { deadline?: number };
interface ApprovalReadOptions extends ApprovalConversationSnapshot {
  deferInvalidation?: boolean;
  now?: Date;
  deadline?: number;
  conversationHistory?: DecisionConversationReader | undefined;
}

interface ApprovalCardsOptions extends ApprovalReadOptions {
  approvalRows: StoredEvent[];
  requesterOnly?: boolean;
  readOnly?: boolean;
}

/** Check every argument and bind the approval id before a retry can create another card. */
function prepareApproval(silo: string, bound: Binding,
  policy: Policy) {
  const args = policy.args.value;
  const review = policy.review;
  if (!review || !(args instanceof Map) || !policy.revision) {
    throw new Error('Review unavailable');
  }
  const reviewedFields = new Set(review.fields);
  if (reviewedFields.size !== review.fields.length || !reviewedFields.has(review.targetArgument)) {
    throw new Error('Unreviewed arguments');
  }
  for (const field of args.keys()) {
    if (!reviewedFields.has(field)) throw new Error('Unreviewed arguments');
  }
  const missingFields: string[] = [];
  for (const field of review.fields) {
    const argument = args.get(field);
    if (!argument) {
      missingFields.push(field);
      continue;
    }
    if (argument.kind === JsonKind.Object || argument.kind === JsonKind.Array) {
      throw new Error('Unreviewed arguments');
    }
  }
  const targetText = reviewTarget(args, review.targetArgument, missingFields);
  const reviewDetails = {
    action: review.action,
    tool: policy.name,
    target: targetText,
    data: policy.args.canonical,
    destination: policy.destination,
    account: approvalAccount(policy),
    consequence: review.consequence,
  };
  const details = approvalReviewSchema.parse(reviewDetails);
  const binding = {
    ...bound,
    tool: policy.name,
    toolRevision: policy.revision,
    schemaDigest: policy.schemaDigest,
    connectionId: bound.connectionId,
    profile: policy.personal?.profileId ?? 'none',
    policySequence: policy.policy.policyRevision,
    ...(policy.dispatchBinding ? { dispatchBinding: policy.dispatchBinding } : {}),
    digestVersion: 'lossless-json-v1' as const,
    argumentsDigest: sha256Hex(policy.args.canonical),
  };
  const text = JSON.stringify(details);
  const reviewDigest = sha256Hex(text);
  const approvalId = sha256Hex(JSON.stringify([silo, binding, reviewDigest]));
  return { binding, text, reviewDigest, approvalId, stepUp: review.stepUp, missingFields };
}

/** Identify the account the tool will use before the member consents. */
function approvalAccount(policy: Policy) {
  if (policy.personal) {
    return `Personal account · ${policy.personal.accountLabel} (profile: ${policy.personal.profileId})`;
  }
  return 'No account · profile: none (credential-free connection)';
}

/** Show the argument as the caller supplied it and flag a missing or empty target for review. */
function reviewTarget(args: Map<string, JsonValue>, targetArgument: string,
  missingFields: string[]): string
{
  const target = args.get(targetArgument);
  let targetText = target?.canonical ?? '';
  if (target?.kind === JsonKind.String)
    targetText = target.value;
  if (targetText === '' && !missingFields.includes(targetArgument)) {
    missingFields.push(targetArgument);
  }
  return targetText;
}

/** Reuse the same request so a retry cannot reopen an ended approval. */
async function askApproval(store: EventStore, silo: string, bound: Binding,
  policy: Policy, now: Date, deadline: number, prepared: ReturnType<typeof prepareApproval>,
  conversationRows?: StoredEvent[]) {
  const { binding, text, reviewDigest, approvalId, stepUp, missingFields } = prepared;
  const subject = `approval-${approvalId}`;
  if (!(await history(store, subject, silo, deadline)).length) {
    const lifetime = approvalLifetime(policy.waitLimited);
    const expiresAt = new Date(now.getTime() + lifetime).toISOString();
    const request = { ...binding, approvalId, missingFields, expiresAt, stepUp,
      review: text, reviewDigest };
    const requestId = `request-${approvalId}`;
    const event = envelope(silo, subject, ApprovalEventType.Requested, request, requestId);
    const command = { event, expectedSequence: 0 };
    const result = await store.append(command);
    if (result.status !== 'appended' && result.status !== 'conflict') throw new Error('Approval persistence unavailable');
  }
  const readOptions = { now, deadline, conversationRows };
  const current = await readApproval(store, silo, approvalId, readOptions);
  if (sha256Hex(current.request.review) !== reviewDigest) throw new Error('Review unavailable');
  return current;
}

/** Let callers recognise a missing request without exposing the approval id. */
export class ApprovalNotFound extends Error {
  /** Keep the failure message independent of the tool and its arguments. */
  constructor() {
    super('Approval not found');
  }
}

/** Rebuild a request and record its expiry or cancellation unless the caller defers writes. */
export async function readApproval(store: EventStore, silo: string, approvalId: string,
  options: ApprovalReadOptions = {}):
  Promise<{ request: Request; state: ApprovalCard['state']; sequence: number;
    requestPosition: number; conversationPosition: number; canRetry: boolean; toolReplied: boolean;
    retryRequested: boolean;
    invalidation?: EventEnvelope } &
    ReturnType<typeof approvalRecord>> {
  const now = options.now ?? new Date();
  const deadline = options.deadline ?? Infinity;
  const rows = await history(store, `approval-${approvalId}`, silo, deadline);
  if (rows.length === 0) throw new ApprovalNotFound();
  const request = toolApprovalRequestedDataSchema.parse(rows[0]?.event.data);
  const record = approvalRecord(rows);
  const { state, permitId } = record;
  const sequence = rows.at(-1)!.sequence;
  const retryRequested = rows.at(-1)?.event.type === ApprovalEventType.RetryRequested;
  let conversationPosition = 0;
  const dispatch = await verifiedDispatch(store, silo, approvalId, permitId, deadline, state);
  const { toolReplied } = dispatch;
  let canRetry = dispatch.canRetry;
  const needsCurrentChecks = canRetry || state === states.requested || state === states.approved;
  if (needsCurrentChecks) {
    const conversation = await approvalConversationSnapshot(store, silo, request, options);
    const invalidationRead: ApprovalInvalidationRead = { request, requestPosition: rows[0]!.sequence,
      deadline, snapshot: conversation };
    const checked = await approvalInvalidation(store, silo, invalidationRead);
    conversationPosition = checked.conversationPosition;
    let terminal = approvalTerminalState(checked.closed, request.expiresAt, now);
    if (checked.cancelReason === ApprovalCancelReason.Takeover && permitId) {
      // Retain dispatch evidence even when takeover prevents an explicitly requested retry.
      canRetry = false;
      terminal = undefined;
    }
    if (terminal) {
      const event = endedApproval(silo, approvalId, terminal, checked.cancelReason);
      if (options.deferInvalidation) {
        // Let the HTTP command check ownership and current write access before saving.
        return { ...record, request, state, sequence, requestPosition: rows[0]!.sequence,
          conversationPosition, canRetry, toolReplied, retryRequested, invalidation: event };
      }
      const result = await store.append({ event, expectedSequence: sequence });
      if (result.status === 'unavailable') throw new Error('Approval persistence unavailable');
      const readOptions = { now, deadline, conversationRows: conversation.conversationRows,
        conversationPosition, conversationHistory: options.conversationHistory };
      return readApproval(store, silo, approvalId, readOptions);
    }
  }
  return { ...record, request, state, sequence, requestPosition: rows[0]!.sequence,
    conversationPosition, canRetry, toolReplied, retryRequested };
}

/** Keep the reason on a cancellation. An expiry only identifies the request that timed out. */
function endedApproval(silo: string, approvalId: string,
  state: typeof states.cancelled | typeof states.expired, cancelReason: ApprovalCard['cancelReason'])
{
  const subject = `approval-${approvalId}`;
  if (state === states.cancelled)
  {
    const cancellation = { approvalId, cancelReason };
    return envelope(silo, subject, ApprovalEventType.Cancelled, cancellation);
  }
  const expiry = { approvalId };
  return envelope(silo, subject, ApprovalEventType.Expired, expiry);
}

/** Reuse the history already checked for this turn or read it at a known position. */
async function approvalConversationSnapshot(store: EventStore, silo: string, request: Request,
  options: ApprovalReadOptions): Promise<ApprovalConversationSnapshot> {
  const deadline = options.deadline ?? Infinity;
  if (options.conversationRows) {
    return { conversationRows: options.conversationRows,
      conversationPosition: options.conversationPosition };
  }
  if (!options.conversationHistory) {
    const conversationRows = await history(
      store, `conversation-${request.conversationId}`, silo, deadline);
    return { conversationRows, conversationPosition: options.conversationPosition };
  }
  const head = await store.head(undefined, deadline);
  const lookup = { conversationId: request.conversationId, turnId: request.turnId,
    deadline, head };
  const result = await options.conversationHistory(lookup);
  return { conversationRows: result.conversation, conversationPosition: result.sequence };
}

/** Use dispatch evidence to distinguish an unsent call from one with a lost reply. */
async function verifiedDispatch(store: EventStore, silo: string, approvalId: string,
  permitId: string | undefined, deadline: number, state: ApprovalCard['state']) {
  let canRetry = false;
  let toolReplied = false;
  if (state === states.outcome_unknown && permitId) {
    const dispatchRows = await history(store, `decision-${permitId}`, silo, deadline);
    const observation = dispatchRows.at(-1)?.event;
    if (observation?.type === 'tool.dispatch_recorded') {
      const dispatch = toolDispatchRecordedDataSchema.parse(observation.data);
      const provedUnsent = dispatch.evidence === 'connection_refused' ||
        dispatch.evidence === 'adapter_dispatch_refused';
      canRetry = dispatch.approvalId === approvalId && dispatch.requestId === permitId &&
        dispatch.outcome === 'not_dispatched' && provedUnsent;
      // Describe the adapter's reply without changing permission to retry the action.
      toolReplied = dispatch.approvalId === approvalId && dispatch.requestId === permitId &&
        dispatch.outcome === 'responded' && dispatch.evidence === 'adapter_response_received';
    }
  }
  return { canRetry, toolReplied };
}

/** Distinguish a closed turn from an expired request when the member returns. */
function approvalTerminalState(closed: boolean, expiresAt: string, now: Date) {
  if (closed) {
    return states.cancelled;
  }
  if (Date.parse(expiresAt) <= now.getTime()) {
    return states.expired;
  }
  return undefined;
}

/** Check for changed access or a closed turn since the conversation was read. */
async function approvalChangedSinceRead(store: EventStore, silo: string,
  current: Awaited<ReturnType<typeof readApproval>>, deadline: number) {
  const request = current.request;
  const subjects = [`conversation-${request.conversationId}`,
    `participation-${request.conversationId}`];
  // Resume both streams from the saved global position. Do not reread messages.
  const fromSequence = current.conversationPosition + 1;
  for (const subject of subjects) {
    for await (const row of store.readStream(subject, fromSequence, deadline)) {
      if (row.event.silo !== silo) throw new Error('Wrong silo');
      if (invalidatesApproval(row.event, request.turnId)) return true;
    }
  }
  const policy = await approvalPolicyChange(store, silo, request, deadline);
  return policy.closed;
}

/** Refuse unavailable actions and require fresh sign-in before a sensitive approval. */
function approvalActionRefusal(current: Awaited<ReturnType<typeof readApproval>>,
  decision: ApprovalDecision['decision'], recentAuth: boolean) {
  const retry = decision === choices.retry;
  if (retry && !current.canRetry) return 'conflict' as const;
  if (!retry && current.state !== states.requested)
    return 'conflict' as const;
  if (decision !== choices.rejected && current.request.missingFields?.length) {
    return 'conflict' as const;
  }
  if (decision !== choices.rejected && current.request.stepUp && !recentAuth) {
    return approvalStepUpRequired;
  }
  return undefined;
}

/** Record the reason a pending request ended after checking current write access. */
async function saveApprovalInvalidation(store: EventStore, event: EventEnvelope,
  expectedSequence: number, fresh: FreshAuthority) {
  await fresh();
  const command: AppendCommand = { event, expectedSequence };
  if (fresh.deadline !== undefined) command.deadline = fresh.deadline;
  const result = await store.append(command);
  if (result.status === 'unavailable') throw new Error('Approval persistence unavailable');
  return { status: 'conflict' } as const;
}

/**
 * Record the requester's decision only while the reviewed request is current.
 * Callers must supply the checked request and a way to recheck access before writing.
 * A concurrent change or expiry prevents the decision from taking effect.
 */
export async function decideApproval(store: EventStore, silo: string, approvalId: string,
  memberId: string, decision: ApprovalDecision['decision'], recentAuth: boolean,
  fresh: FreshAuthority, current: Awaited<ReturnType<typeof readApproval>>, now = new Date()) {
  const beganAt = performance.now();
  if (current.request.approvalId !== approvalId || current.request.requesterId !== memberId) {
    throw new Error('Requester only');
  }
  if (current.invalidation) {
    return saveApprovalInvalidation(store, current.invalidation, current.sequence, fresh);
  }
  const refusal = approvalActionRefusal(current, decision, recentAuth);
  if (refusal) return { status: refusal };
  const deadline = fresh.deadline ?? Infinity;
  if (await approvalChangedSinceRead(store, silo, current, deadline)) {
    return { status: 'conflict' } as const;
  }
  await fresh();
  if (await approvalChangedSinceRead(store, silo, current, deadline)) {
    return { status: 'conflict' } as const;
  }
  const checkedAt = new Date(now.getTime() + performance.now() - beganAt);
  if (Date.parse(current.request.expiresAt) <= checkedAt.getTime()) {
    const event = endedApproval(silo, approvalId, states.expired, undefined);
    const command: AppendCommand = { event, expectedSequence: current.sequence };
    if (Number.isFinite(deadline)) command.deadline = deadline;
    const result = await store.append(command);
    if (result.status === 'unavailable') throw new Error('Approval persistence unavailable');
    return { status: 'conflict' } as const;
  }
  const subject = `approval-${approvalId}`;
  let record: EventEnvelope;
  if (decision === choices.retry)
  {
    const request = { approvalId };
    record = envelope(silo, subject, ApprovalEventType.RetryRequested, request);
  }
  else
  {
    const choice: ApprovalDecidedData = { approvalId, decidedBy: memberId, decision };
    record = envelope(silo, subject, ApprovalEventType.Decided, choice);
  }
  const principal = { kind: principalSchema.shape.kind.enum.human, id: memberId };
  const event = serverEvent({ ...record, principal });
  const command: AppendCommand = { event, expectedSequence: current.sequence };
  if (Number.isFinite(deadline)) command.deadline = deadline;
  return store.append(command);
}

/** Allow one permit to use a complete approval before it expires. */
async function consumeApproval(store: EventStore, silo: string, current: Awaited<ReturnType<typeof readApproval>>, permitId: string, fresh: () => Promise<void>, now: () => Date) {
  if (current.state !== states.approved || current.request.missingFields?.length)
    return false;
  await fresh(); // Fence first; the single-use append is the last authority acquisition.
  if (Date.parse(current.request.expiresAt) <= now().getTime()) return false;
  const approvalId = current.request.approvalId;
  const use = { approvalId, permitId };
  const event = envelope(silo, `approval-${approvalId}`, ApprovalEventType.Used, use);
  const command = { event, expectedSequence: current.sequence };
  const result = await store.append(command);
  return result.status === 'appended';
}

/** Build reviews for this conversation and reject a review whose digest has changed. */
export async function approvalCards(store: EventStore, silo: string, conversationId: string,
  memberId: string, options: ApprovalCardsOptions): Promise<ApprovalCard[]> {
  const now = options.now ?? new Date();
  const deadline = options.deadline ?? Infinity;
  const readOptions = { now, deadline, conversationHistory: options.conversationHistory,
    deferInvalidation: options.readOnly === true };
  const ids: string[] = [];
  for (const { event } of options.approvalRows) {
    if (event.silo !== silo || event.type !== ApprovalEventType.Requested)
      continue;
    const request = toolApprovalRequestedDataSchema.parse(event.data);
    // Withhold other people's reviews when reading a shared child.
    if (options.requesterOnly && request.requesterId !== memberId) continue;
    if (request.conversationId === conversationId) ids.push(request.approvalId);
  }
  const cards: ApprovalCard[] = [];
  for (const id of ids) {
    const current = await readApproval(store, silo, id, readOptions);
    if (options.readOnly && current.invalidation) {
      current.state = current.invalidation.type === ApprovalEventType.Expired ? states.expired : states.cancelled;
      current.canRetry = false;
    }
    const { request } = current;
    const text = request.review;
    if (sha256Hex(text) !== request.reviewDigest) throw new Error('Review digest mismatch');
    const card = approvalCard(current, memberId, text);
    if (card.canDeny) {
      card.personalChoice = await approvalPersonalChoice(store, silo, request);
    }
    cards.push(card);
  }
  return cards;
}

/** Check saved review fields and retain the cause if a damaged review cannot be shown. */
export function readStoredApprovalReview(text: string) {
  try {
    return approvalReviewSchema.parse(JSON.parse(text));
  } catch (cause) {
    // Treat malformed saved content as an unavailable review, not invalid browser input.
    throw new Error('Review unavailable', { cause });
  }
}

/** Offer actions only to the requester and withhold approval when details are missing. */
function approvalCard(current: Awaited<ReturnType<typeof readApproval>>, memberId: string,
  text: string): ApprovalCard {
  const { request, state, canRetry, requestedAt, decidedAt, usedAt, endedAt,
    cancelReason, uses, toolReplied } = current;
  const canDeny = memberId === request.requesterId && state === states.requested;
  const missingFields = request.missingFields ?? [];
  const canApprove = canDeny && missingFields.length === 0;
  const review = readStoredApprovalReview(text);
  const card = { requestedAt, decidedAt, usedAt, endedAt, cancelReason, uses, canApprove,
    canDeny, canRetry: canRetry && memberId === request.requesterId, toolReplied,
    missingFields, approvalId: request.approvalId, conversationId: request.conversationId,
    turnId: request.turnId,
    requesterId: request.requesterId,
    expiresAt: request.expiresAt, state, stepUp: request.stepUp, canDecide: canApprove, review };
  return card;
}


/** Refuse a changed request without revealing or consuming the approval for the original one. */
function mismatchedApproval()
{
  return { outcome: DecisionOutcome.Deny, reason: approvalMismatch, approvalId: undefined } as const;
}

/** Check the exact tool request and bind the single permitted use to this dispatch. */
export async function approvalDecision(store: EventStore, silo: string, bound: Binding,
  policy: Policy, now: () => Date, fresh: FreshAuthority, requestId: string, conversationRows?: StoredEvent[]) {
  if (policy.expectedApproval && policy.outcome !== DecisionOutcome.Ask) {
    return mismatchedApproval();
  }
  if (policy.outcome !== DecisionOutcome.Ask || !policy.review) {
    return { outcome: policy.outcome, reason: policy.reason, approvalId: undefined };
  }
  await fresh();
  const deadline = fresh.deadline ?? Infinity;
  const prepared = prepareApproval(silo, bound, policy);
  if (policy.expectedApproval && policy.expectedApproval !== prepared.approvalId) {
    return mismatchedApproval();
  }
  const approval = await askApproval(store, silo, bound, policy, now(), deadline,
    prepared, conversationRows);
  // Require the approval id added by the held proxy path; a new Codex call lacks it.
  if (approval.retryRequested && policy.expectedApproval !== approval.request.approvalId) {
    return mismatchedApproval();
  }
  const used = await consumeApproval(store, silo, approval, requestId, fresh, now);
  if (used) {
    return { outcome: DecisionOutcome.Allow, reason: approvalUsed,
      approvalId: approval.request.approvalId } as const;
  }
  // Read the saved state after a competing use. A stale approved read grants nothing
  // and must not tell the refused caller that the replacement use is still available.
  let state = approval.state;
  if (state === states.approved) {
    const subject = `approval-${approval.request.approvalId}`;
    const rows = await history(store, subject, silo, deadline);
    state = approvalRecord(rows).state;
  }
  return { outcome: DecisionOutcome.Ask, reason: `approval_${state}`,
    approvalId: approval.request.approvalId } as const;
}

/** Limit how long the computer can wait for the member to review this request. */
function approvalLifetime(waitLimited: boolean) {
  if (waitLimited) return 900_000;
  return 86400_000;
}
