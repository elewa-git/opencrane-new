/** @file Check history filters and the public evidence Web may display for each recorded change. */
import { z } from 'zod';

import { DecisionOutcome } from '@opencrane/events-decisions';
import { EffectResolution, ObservationOutcome } from '@opencrane/events-effects/values';
import { memberRoleSchema } from '@opencrane/events-people-membership';
import { MemberOperation } from '@opencrane/events-people-membership/records';
import { requestReferenceSchema } from '@opencrane/events-fields';
import { CallEvidence } from '@opencrane/protocol-models-spending/values';

/** Limit reasons in public history to these labels and the fixed fallback for withheld details. */
export const auditReasons = {
  /** Show who initiated a request to take control of the desktop. */
  requester_requested: 'Requester asked for control',
  /** Explain why another participant cannot take control. */
  requester_only: 'Only the requester may take control',
  /** Warn that an intervening change prevents the requested handover. */
  control_conflict: 'Control request conflicts with saved state',
  /** Report a refusal without passing on private access details. */
  access_refused: 'Request refused',
  /** Use when an invitation belongs to another signed-in account. */
  wrong_identity: 'Invitation is for another account',
  /** Explain that the person who invited the member has lost that permission. */
  inviter_authority_ended: 'The inviter is no longer an owner or admin',
  /** Show when the verified details differ from the invitation. */
  identity_mismatch: 'The invitation does not match the intended person',
  /** Explain why the person does not need another membership. */
  already_member: 'The person is already a member',
  /** Report that membership ended before this request could proceed. */
  access_removed: 'Membership has ended',
  /** Ask the reader to check newer information before trying again. */
  concurrent_change: 'The reviewed information changed',
  /** Avoid exposing the contents of a missing or replaced invitation. */
  unknown_invitation: 'The invitation is unknown or replaced',
  /** Explain that the time allowed for joining has passed. */
  expired_invitation: 'The invitation has expired',
  /** Show when an invitation lacks a verified account or expiry. */
  unbound_invitation: 'The invitation has no verified account or expiry',
  /** Report that this invitation can no longer be accepted. */
  invitation_not_pending: 'The invitation is no longer pending',
  /** Direct role changes involving owners to the ownership process. */
  ownership_stream_required: 'Ownership needs the ownership process',
  /** Request a recent sign-in that confirms the email address. */
  sign_in_again: 'A recent sign-in with a verified email is required',
  /** Report an unsupported address without disclosing it. */
  unsupported_email: 'The email address is unsupported',
  /** Record permission for a model request separately from its outcome. */
  model_allowed: 'Model call permitted',
  /** Explain that the tool rule permitted the call. */
  policy_allow: 'Tool policy permits this call',
  /** Explain that the tool rule prevented the call. */
  policy_block: 'Tool policy blocks this call',
  /** Show that the requester must decide before the call can proceed. */
  approval_required: 'Requester approval needed',
  /** Identify a spending limit that prevented the request. */
  budget_exhausted: 'Spending cap reached',
  /** Record that a decision was requested for this operation. */
  approval_requested: 'Requester approval needed',
  /** Distinguish an accepted request from an approval already used. */
  approval_approved: 'Approval not consumed',
  /** Report that the operation consumed its single approval. */
  approval_used: 'Single-use approval consumed',
  /** Show that the requester declined the proposed action. */
  approval_denied: 'Requester declined approval',
  /** Report that the approval window closed before use. */
  approval_expired: 'Approval expired',
  /** Report a cancelled approval without implying a refusal. */
  approval_cancelled: 'Approval cancelled',
  /** Avoid implying that a consumed approval proves the call succeeded. */
  approval_outcome_unknown: 'Approval already consumed; outcome unknown',
  /** Withhold internal refusal details from the activity list. */
  request_refused: 'Request refused',
  /** Distinguish a failed access check from an explicit refusal. */
  authority_unavailable: 'Authority unavailable',
  /** Report the absence of an observation needed to settle a charge. */
  settle_timeout: 'Observation missing',
  /** Keep a missing tool cost distinct from a free call. */
  unknown_cost: 'Tool cost unavailable',
  /** Explain that a price was unavailable for this operation. */
  unknown_tariff: 'Price unavailable',
  /** Report loss of the computer without exposing its internal address. */
  computer_lost: 'Computer unavailable',
  /** Flag a recorded action that has no matching permission. */
  effect_without_permit: 'Effect has no matching permission',
  /** Explain an authentication refusal without exposing the credential. */
  jwt_failed: 'Gateway authentication refused',
  /** Show that the gateway refused to send the request. */
  dispatch_denied: 'Gateway refused dispatch',
} as const;

/** Distinguish who acted without inferring a person from an unverified entry. */
export const AuditActorKind = {
  /** A named person still needs an authoritative record for a verified label. */
  Person: 'person',
  /** A permitted assistant action may include its identifier. */
  Agent: 'agent',
  /** A background operation may carry the service identifier. */
  System: 'system',
  /** Withhold the identity when the actor is unverified. */
  Unverified: 'unverified',
} as const;

/** Tell an observed balance apart from one still being applied or too old to show. */
export const AccountingCheck = {
  /** Report the amounts at the given position and time. */
  Current: 'current',
  /** Wait for the accounting view to catch up with the saved changes. */
  Applying: 'applying',
  /** Keep the amounts hidden when a current balance cannot be confirmed. */
  Unavailable: 'unavailable',
} as const;

/** Describe the charge or hold observed at the last successful accounting check. */
const accountingStates = Object.values(CallEvidence);
/** Show whether a related observation can accompany the saved evidence. */
const joinStates = [AccountingCheck.Current, AccountingCheck.Unavailable] as const;
/** Show whether a particular reader has applied the saved membership change. */
const progressStates = [AccountingCheck.Current, AccountingCheck.Applying] as const;

/** Identify the last recorded stage of a scheduled run, even when its dispatch is uncertain. */
const routineStages = [
  'due', 'skipped', 'missed', 'admitted', 'prepared', 'send_uncertain', 'stop_requested', 'finished',
] as const;
/** Show how a scheduled run finished independently of its settlement. */
const routineOutcomes = ['succeeded', 'failed', 'cancelled', 'interrupted'] as const;
/** Keep scheduled memory preparation separate from a completed run. */
const maintenanceActions = ['due', 'prepared', 'refused', 'missed', 'no_changes'] as const;
/** Limit history links for nightly maintenance to personal memory. */
const MaintenanceScope = {
  /** Keep the maintenance allowance and link tied to one person. */
  Personal: 'person',
} as const;

/** Mark whether the reader may see the delegated task. */
const delegationVisibility = ['visible', 'restricted'] as const;
/** Describe how execution ended, regardless of the outcome of a charge. */
const executionOutcomes = ['completed', 'failed', 'cancelled'] as const;
/** Identify a completed result or an update while the delegated task is still running. */
const publicationKinds = ['final', 'interim'] as const;
/** Identify the membership or ownership change that a receipt describes. */
export const AuditMembershipOperation = {
  ...MemberOperation,
  /** A member lost access to the organisation. */
  Remove: 'remove',
  /** An administrator changed a member's role. */
  RoleChange: 'role_change',
  /** The proposed owner must still accept the appointment. */
  TransferIntent: 'transfer_intent',
  /** The appointment took effect without a separate confirmation. */
  Appointment: 'appointment',
  /** The proposed owner accepted the appointment. */
  OwnershipConfirmation: 'ownership_confirmation',
  /** An owner returned to the administrator role. */
  StepDown: 'step_down',
} as const;

/** Identify where the record originated so the reader can interpret its status. */
export const AuditSource = {
  /** A permission check decided whether to allow a request. */
  PermissionCheck: 'decision',
  /** A gateway observed a request or its result. */
  Gateway: 'gateway',
  /** A Computer reported what happened during a turn. */
  Computer: 'computer',
  /** The event itself confirms the change. */
  Authoritative: 'authoritative',
} as const;

/** Accept only an explicit decision when filtering the history. */
const decisions = Object.values(DecisionOutcome);
/** A row may describe an effect without a matching decision. */
const rowDecisions = [...decisions, 'not_recorded'] as const;

/** Describe what the available evidence says about a request. */
export const AuditOutcome = {
  ...ObservationOutcome,
  /** The available records do not establish what happened. */
  Unknown: CallEvidence.Unknown,
  /** The request was stopped before it could be sent. */
  NotDispatched: CallEvidence.NotDispatched,
  /** The event was saved without a separate result. */
  Recorded: 'recorded',
} as const;

/** Keep the wire values as the keys that Web reads from the history schemas. */
const outcomes = Object.values(AuditOutcome);
/** A record with evidence may describe either an explicit decision or a result. */
const evidenceStates = [...decisions, ...outcomes] as const;
/** Stand in for a reason that administrators may not see. */
export const withheldAuditText = 'Recorded reason withheld';
/** Accept only public descriptions, including the fallback used for hidden reasons. */
const publicReasons = [...Object.values(auditReasons), withheldAuditText] as const;
/** Narrow a search to the prefix of one recorded event type. */
const eventPrefixes = [
  'decision', 'effect', 'approval', 'mcp', 'connection', 'egress', 'takeover', 'team',
  'ownership', 'assistant', 'grant', 'budget', 'tool', 'credential', 'security',
  'gateway', 'agent', 'member', 'computer', 'silo', 'conversation', 'delegation',
  'memory', 'provider', 'model', 'routine',
] as const;
/** Include several related event types in one history search. */
const eventFamilies = ['members', 'tools', 'spending', 'memory', 'routines'] as const;

const text = z.string();
const id = text.regex(/^[\w:.-]{1,300}$/u);
const digest = text.regex(/^[a-f0-9]{64}$/u);
const executionReason = text.regex(/^[a-z][a-z0-9_]{1,63}$/u);
const utc = z.iso.datetime({ offset: false });
const recordedAt = z.iso.datetime({ offset: true });
const taskLink = z.union([
  text.regex(/^\/workspace\?conversation=[\w:.-]{1,300}$/u),
  text.regex(/^\/api\/memory\/[a-f0-9]{64}\/maintenance$/u),
]);

const actor = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal(AuditActorKind.Person), id }),
  z.strictObject({ kind: z.literal(AuditActorKind.Agent), id: id.optional() }),
  z.strictObject({ kind: z.literal(AuditActorKind.System), id: id.optional() }),
  z.strictObject({ kind: z.literal(AuditActorKind.Unverified) }),
]);

const integer = z.int();
const positiveInteger = integer.positive();
const nonnegativeInteger = integer.nonnegative();
const allowanceCents = nonnegativeInteger.safe();
const number = z.number();
const wholeNumber = number.int();
const position = wholeNumber.positive();
const amount = wholeNumber.nonnegative();
const amountCents = amount.safe();

const currentAccounting = z.discriminatedUnion('status', [
  z.strictObject({
    status: z.literal(AccountingCheck.Current),
    checkedAt: utc,
    sequence: nonnegativeInteger,
    generation: nonnegativeInteger,
    state: z.enum(accountingStates),
    heldCents: nonnegativeInteger,
    settledCents: nonnegativeInteger.nullable(),
  }),
  z.strictObject({
    status: z.literal(AccountingCheck.Applying),
    checkedAt: utc,
    sequence: nonnegativeInteger.optional(),
    generation: nonnegativeInteger.optional(),
  }),
  z.strictObject({ status: z.literal(AccountingCheck.Unavailable), checkedAt: utc }),
]);

const readerProgress = z.enum(progressStates);
const progress = z.strictObject({
  readModel: readerProgress,
  iam: readerProgress,
  checkedAt: utc,
});

/** Reject private or unrecognised fields in a single piece of evidence. */
export const auditRecordSchema = z.strictObject({
  routineState: z.optional(z.enum(routineStages)),
  routineFinishOutcome: z.optional(z.enum(routineOutcomes)),
  routineSettled: z.optional(z.boolean()),
  maintenanceAction: z.optional(z.enum(maintenanceActions)),
  maintenanceScopeKind: z.optional(z.literal(MaintenanceScope.Personal)),
  maintenanceScopeId: digest.optional(),
  maintenanceMemberId: id.optional(),
  maintenanceReference: id.optional(),
  maintenanceRootId: digest.optional(),
  maintenanceAllowanceCents: allowanceCents.optional(),
  delegationAccess: z.optional(z.enum(delegationVisibility)),
  delegationId: id.optional(),
  parentDelegationId: id.optional(),
  rootId: id.optional(),
  assistantId: id.optional(),
  delegationGeneration: positiveInteger.optional(),
  executionOutcome: z.optional(z.enum(executionOutcomes)),
  executionReason: executionReason.optional(),
  moneyStatus: z.optional(z.literal(AccountingCheck.Unavailable)),
  effectStatus: z.optional(z.literal(AccountingCheck.Unavailable)),
  joinStatus: z.optional(z.enum(joinStates)),
  startEventId: id.optional(),
  startPosition: positiveInteger.optional(),
  terminalEventId: id.optional(),
  terminalPosition: positiveInteger.optional(),
  parentConversationId: id.optional(),
  childConversationId: id.optional(),
  resultEventId: id.optional(),
  publicationKind: z.optional(z.enum(publicationKinds)),
  taskHref: taskLink.optional(),
  currentAccounting: currentAccounting.optional(),
  computerId: id.optional(),
  generation: positiveInteger.optional(),
  takeoverId: id.optional(),
  leaseId: id.optional(),
  affectedTurnCount: nonnegativeInteger.optional(),
  requesterEventId: id.optional(),
  memberId: id.optional(),
  invitationId: id.optional(),
  operation: z.optional(z.enum(Object.values(AuditMembershipOperation))),
  previousRole: memberRoleSchema.optional(),
  newRole: memberRoleSchema.optional(),
  appointmentId: id.optional(),
  progress: progress.optional(),
  role: memberRoleSchema.optional(),
  recordedAt: recordedAt.optional(),
  actor: actor.optional(),
  commandRef: digest.optional(),
  savedOutcome: z.optional(z.enum(Object.values(EffectResolution))),
  eventId: id,
  type: id,
  position,
  source: z.enum(Object.values(AuditSource)),
  status: z.enum(evidenceStates),
  reason: z.optional(z.enum(publicReasons)),
  amountCents: amountCents.optional(),
});

const outcome = z.enum(outcomes);

/** Keep a decision and its reported outcome together with the evidence the viewer can read. */
export const auditRowSchema = z.strictObject({
  id,
  requestId: requestReferenceSchema.optional(),
  permitId: id.optional(),
  conversationId: id.optional(),
  turnId: id.optional(),
  requesterId: id.optional(),
  contextDigest: digest.optional(),
  decision: z.enum(rowDecisions),
  outcome,
  reservedCents: amountCents.optional(),
  settledCents: amountCents.optional(),
  records: z.array(auditRecordSchema),
  hasMoreEvidence: z.optional(z.boolean()),
});

/** Return the next position only when the reader can ask for an older page. */
export const auditResponseSchema = z.strictObject({
  rows: z.array(auditRowSchema),
  nextBefore: position.optional(),
});

/** Return a short first page when the reader leaves out the size. */
const defaultPageSize = 20;
/** Limit the entries or pieces of evidence in one response. */
const maximumPageSize = 50;

const queryNumber = z.coerce.number();
const queryInteger = queryNumber.int();
const queryPosition = queryInteger.positive();
const before = queryPosition.safe();
const requestedSize = queryInteger.min(1);
const boundedSize = requestedSize.max(maximumPageSize);
const pageFields = {
  before: before.optional(),
  limit: boundedSize.default(defaultPageSize),
};

/** Check search fields and limit the number of history entries requested at once. */
export const auditFilterSchema = z.strictObject({
  ...pageFields,
  from: utc.optional(),
  to: utc.optional(),
  type: z.optional(z.enum(eventPrefixes)),
  family: z.optional(z.enum(eventFamilies)),
  actorId: id.optional(),
  outcome: outcome.optional(),
  reference: id.optional(),
  requestId: requestReferenceSchema.optional(),
  turnId: id.optional(),
  decision: z.optional(z.enum(decisions)),
});

/** Limit how much evidence the browser can request for one entry. */
export const auditDetailFilterSchema = z.strictObject(pageFields);

/** Keep each page of supporting evidence tied to the selected history entry. */
export const auditDetailSchema = z.strictObject({
  id,
  records: z.array(auditRecordSchema),
  nextBefore: position.optional(),
});
