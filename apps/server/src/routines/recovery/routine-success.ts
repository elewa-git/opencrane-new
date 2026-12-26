/** @file Check the recorded tool result and budget before completing an existing run. */
import { z } from 'zod';

import type { EventStore } from '@opencrane/event-store/jetstream';
import type { StoredEvent } from '@opencrane/event-store/contract';
import { companyCredentialReleaseSchema } from '@opencrane/events-tools-credentials/release';
import type { CompanyCredentialRelease as Release } from '@opencrane/events-tools-credentials/types';
import { agentToolCallFinishedDataSchema }
  from '@opencrane/events-conversations-activity/tool-activity';
import { ComputerReportType } from '@opencrane/events-conversations-reports';
import { EventSource, PrincipalKind } from '@opencrane/events-envelope';
import { TurnStatus } from '@opencrane/events-conversations-turns/fields';
import {
  approvalUsed, DecisionEventType, DecisionOutcome, DecisionRoute,
} from '@opencrane/events-decisions';
import { BudgetEventType } from '@opencrane/events-fields/budget';
import { decisionRecordedDataSchema } from '@opencrane/events-decisions/recorded';
import {
  ToolDispatchEvidence, ToolDispatchOutcome, toolDispatchRecordedDataSchema,
} from '@opencrane/events-tools-calls/dispatch';
import { parseEventByType } from '@opencrane/events/parse';
import { history } from '@opencrane/event-store/event-history';

import type {
  RoutineBudgetRoot as Root,
  RoutineCompanyAccount as Definition,
  RoutineModelCall,
  RoutineStore,
  RoutineSuccessRun,
} from '../verification.types.ts';
import { reservationRoot, settlementIdentity } from './routine-spending.ts';

/** Match saved text exactly without normalising account or model identifiers. */
const text = z.string();
/** Reject fractions in generation numbers, event positions and amounts. */
const integer = z.int();
/** Accept a saved event or reservation ID only when present. */
const nonemptyId = text.min(1);
/** Reject negative charges as well as fractions of a euro cent. */
const cents = integer.nonnegative();

/** Require the original event ID and its positive position in the result stream. */
const reference = z.strictObject({ eventId: nonemptyId, position: integer.positive() });

/** Compare the model’s recorded turn and payer with the budget allocation. */
const modelCall = z.object({
  requesterId: text,
  assistantId: text,
  computerId: text,
  generation: integer,
  conversationId: text,
  turnId: text,
  threadId: text,
  payingGroupId: text,
});

/** Read the identifiers and amount of the reservation selected for this run. */
const modelReservation = z.object({
  reservationId: text,
  permitId: text,
  amountCents: cents,
  payingGroupId: text,
  assistantId: text,
  modelCall,
});

/** Retain the optional outcome so an uncertain settlement cannot prove success. */
const modelSettlement = z.object({
  permitId: text,
  settledCents: cents,
  outcome: text.optional(),
});

/** Match a request and its reservation to the saved result of the tool call. */
export const successEvidenceSchema = z.strictObject({
  requestId: z.uuid(), resultReference: reference, reservationId: nonemptyId,
});
type Evidence = z.infer<typeof successEvidenceSchema>;
type Decision = z.infer<typeof decisionRecordedDataSchema>;

/** Reject evidence that arrived after the original history deadline. */
async function read(store: EventStore, subject: string, silo: string, deadline: number)
{
  const rows = await history(store, subject, silo, deadline);
  if (performance.now() >= deadline)
    throw new Error('History expired');
  return rows;
}

/** Find the saved event by its type, identifier and stream position. */
function matchingRow(rows: StoredEvent[], type: string, referenceValue: Evidence['resultReference'])
{
  /** Match the position and event identifier supplied by the caller. */
  function hasReference(candidate: StoredEvent)
  {
    return candidate.event.id === referenceValue.eventId;
  }
  const row = rows.find(hasReference);
  if (!row || row.sequence !== referenceValue.position || row.event.type !== type) {
    throw new Error('Missing saved evidence');
  }
  const parsed = parseEventByType(row.event);
  if (!parsed.success)
    throw new Error('Invalid saved evidence');
  return row;
}

/** Reject a receipt saved by the wrong service or principal. */
function requireSource(row: StoredEvent, source: string, principalKind: string,
  principalId: string)
{
  if (row.event.source !== source || row.event.principal?.kind !== principalKind ||
      row.event.principal.id !== principalId) {
    throw new Error('Evidence came from another actor');
  }
}

/** Match the approved request to the release and the saved turn. */
function requireDecisionIdentity(decision: Decision, release: Release, evidence: Evidence,
  root: Root)
{
  if (decision.outcome !== DecisionOutcome.Allow || decision.route !== DecisionRoute.Mcp ||
      decision.reason !== approvalUsed || decision.requestId !== evidence.requestId ||
      decision.requesterId !== root.requesterId ||
      decision.assistantId !== root.assistantId ||
      decision.conversationId !== root.conversationId || decision.turnId !== root.turnId ||
      decision.permitId !== release.permitId || release.requestId !== evidence.requestId) {
    throw new Error('Company decision changed');
  }
}

/** Keep the approval tied to this routine, occurrence and Computer. */
function requireReleaseRun(release: Release, root: Root,
  routineId: string, occurrenceId: string)
{
  if (release.userId !== root.requesterId || release.assistantId !== root.assistantId ||
      release.computerId !== root.computerId ||
      release.computerGeneration !== root.generation ||
      release.conversationId !== root.conversationId || release.turnId !== root.turnId ||
      release.threadId !== root.threadId || release.rootId !== root.rootId ||
      release.routineId !== routineId || release.occurrenceId !== occurrenceId ||
      release.payingGroupId !== root.payingGroupId) {
    throw new Error('Company run changed');
  }
}

/** Require the same company account, profile and tool as the approved call. */
function requireReleaseAccount(release: Release, definition: Definition, decision: Decision)
{
  if (release.ownerId !== definition.ownerId ||
      release.connectionId !== definition.connectionId ||
      release.profileId !== definition.profileId ||
      release.profileRevision !== definition.profileRevision ||
      release.connectionRevision !== definition.connectionRevision ||
      release.companyAccountId !== definition.companyAccountId ||
      decision.serverId !== release.serverId || decision.toolName !== release.toolName) {
    throw new Error('Company account changed');
  }
}

/** Find the unique decision and check its approval and account references. */
function requireCompanyDecision(rows: StoredEvent[], evidence: Evidence, run: RoutineSuccessRun)
{
  const { root, definition, routineId, occurrenceId } = run;

  /** Count only recorded decisions on the request stream. */
  function isDecision(row: StoredEvent)
  {
    return row.event.type === DecisionEventType.Recorded;
  }
  const decisions = rows.filter(isDecision);
  if (decisions.length !== 1)
    throw new Error('Company decision is not unique');
  requireSource(decisions[0]!, EventSource.Models, PrincipalKind.System, EventSource.Models);
  const decision = decisionRecordedDataSchema.parse(decisions[0]!.event.data);
  const release = companyCredentialReleaseSchema.parse(decision.release);
  if (decisions[0]!.event.correlation.approval !== release.approvalId) {
    throw new Error('Company approval changed');
  }
  requireDecisionIdentity(decision, release, evidence, root);
  requireReleaseRun(release, root, routineId, occurrenceId);
  requireReleaseAccount(release, definition, decision);
  return { decision, release, decisionPosition: decisions[0]!.sequence };
}

/** Require a confirmed response after the decision for the same call. */
function requireUpstreamResult(rows: StoredEvent[],
  decision: Pick<Decision, 'callId' | 'serverId' | 'toolName'>,
  decisionPosition: number, evidence: Evidence, root: Root)
{
  /** Match dispatch receipts for this request. */
  function isOutcome(row: StoredEvent)
  {
    return row.event.type === DecisionEventType.ToolDispatchRecorded;
  }
  const outcomes = rows.filter(isOutcome);
  if (outcomes.length !== 1)
    throw new Error('Upstream outcome is not unique');
  requireSource(outcomes[0]!, EventSource.Models, PrincipalKind.System, EventSource.Models);
  const result = toolDispatchRecordedDataSchema.parse(outcomes[0]!.event.data);
  // Require the saved Allow decision before a response can prove a governed call.
  if (outcomes[0]!.sequence <= decisionPosition ||
      result.requestId !== evidence.requestId || result.outcome !== ToolDispatchOutcome.Responded ||
      (result.evidence !== ToolDispatchEvidence.ResponseReceived &&
        result.evidence !== ToolDispatchEvidence.AdapterResponseReceived) ||
      result.conversationId !== root.conversationId || result.turnId !== root.turnId ||
      result.callId !== decision.callId || result.serverId !== decision.serverId ||
      result.toolName !== decision.toolName) {
    throw new Error('Upstream outcome unconfirmed');
  }
  return result;
}

/** Match the private turn result to the confirmed tool response. */
function requirePrivateResult(rows: StoredEvent[], evidence: Evidence,
  upstream: ReturnType<typeof toolDispatchRecordedDataSchema.parse>, root: Root)
{
  const row = matchingRow(rows, ComputerReportType.ToolCallFinished, evidence.resultReference);
  requireSource(row, EventSource.ComputerBridge, PrincipalKind.Agent, root.assistantId);
  const result = agentToolCallFinishedDataSchema.parse(row.event.data);
  if (result.status !== TurnStatus.Completed || result.conversationId !== root.conversationId ||
      result.turnId !== root.turnId || result.callId !== upstream.callId ||
      result.serverId !== upstream.serverId || result.toolName !== upstream.toolName) {
    throw new Error('Private result does not match');
  }
}

/** Require one model permit for this run and prevent reuse of its separate tool permit. */
function requireRootedPermit(rows: StoredEvent[], root: Root, evidence: Evidence,
  toolPermitId: string)
{
  /** Count issued permits separately from later usage reports. */
  function isReservation(row: StoredEvent)
  {
    return row.event.type === BudgetEventType.Reserved;
  }
  /** Limit the uniqueness check to the routine run being finalised. */
  function belongsToRoot(row: StoredEvent)
  {
    const data = reservationRoot.parse(row.event.data);
    return data.rootId === root.rootId;
  }
  const reservations = rows.filter(isReservation);
  const rooted = reservations.filter(belongsToRoot);
  if (rooted.length !== 1)
    throw new Error('Other rooted spending remains');
  requireSource(rooted[0]!, EventSource.Models, PrincipalKind.System, EventSource.Models);
  const permit = modelReservation.parse(rooted[0]!.event.data);
  const call = permit.modelCall;
  if (permit.reservationId !== evidence.reservationId || permit.permitId === toolPermitId ||
      permit.permitId !== permit.reservationId ||
      permit.payingGroupId !== root.payingGroupId || permit.assistantId !== root.assistantId) {
    throw new Error('Permit attribution changed');
  }
  requireModelCall(call, root);
  return { permit, position: rooted[0]!.sequence };
}

/** Confirm the requester, assistant, turn and payer of the charge. */
function requireModelCall(call: RoutineModelCall, root: Root)
{
  if (call.requesterId !== root.requesterId || call.assistantId !== root.assistantId ||
      call.computerId !== root.computerId || call.generation !== root.generation ||
      call.conversationId !== root.conversationId || call.turnId !== root.turnId ||
      call.threadId !== root.threadId || call.payingGroupId !== root.payingGroupId) {
    throw new Error('Model spending changed');
  }
}

/** Require one final charge for the run’s model permit before recording success. */
function requireSettlement(rows: StoredEvent[], root: Root, evidence: Evidence,
  toolPermitId: string)
{
  const { permit, position } = requireRootedPermit(rows, root, evidence, toolPermitId);
  /** Match final charges separately from spending reservations. */
  function isSettlement(row: StoredEvent)
  {
    return row.event.type === BudgetEventType.Settled;
  }
  /** Select only the charge for this run’s model reservation. */
  function settlesReservation(row: StoredEvent)
  {
    const data = settlementIdentity.parse(row.event.data);
    return data.reservationId === evidence.reservationId;
  }
  const settlements = rows.filter(isSettlement);
  const matching = settlements.filter(settlesReservation);
  if (matching.length !== 1 || matching[0]!.sequence <= position) {
    throw new Error('Missing settlement');
  }
  requireSource(matching[0]!, EventSource.Models, PrincipalKind.System, EventSource.Models);
  const settled = modelSettlement.parse(matching[0]!.event.data);
  if (settled.permitId !== permit.permitId || settled.outcome !== undefined) {
    throw new Error('Settlement is uncertain');
  }
  return { heldCents: 0, settledCents: settled.settledCents };
}

/** Check saved company and money facts before releasing an occupied routine slot. */
export async function proveRoutineSuccess(source: RoutineStore, evidence: Evidence,
  run: RoutineSuccessRun, budgetRows: StoredEvent[], deadline: number)
{
  const { store, silo } = source;
  const { root } = run;
  const decisionRows = await read(store, `decision-${evidence.requestId}`, silo, deadline);
  const conversationRows = await read(store, `conversation-${root.conversationId}`, silo, deadline);
  const { decision, release, decisionPosition } = requireCompanyDecision(decisionRows, evidence, run);
  const upstream = requireUpstreamResult(decisionRows, decision, decisionPosition,
    evidence, root);
  requirePrivateResult(conversationRows, evidence, upstream, root);
  const money = requireSettlement(budgetRows, root, evidence, release.permitId);
  return { ...money, resultReference: evidence.resultReference };
}
