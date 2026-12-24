/** @file Check history filters and the public evidence Web may display for each recorded change. */
import { z } from 'zod';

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

const id = z.string().regex(/^[\w:.-]{1,300}$/u);
const digest = z.string().regex(/^[a-f0-9]{64}$/u);
const utc = z.iso.datetime({ offset: false });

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

const actor = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal(AuditActorKind.Person), id }).strict(),
  z.object({ kind: z.literal(AuditActorKind.Agent), id: id.optional() }).strict(),
  z.object({ kind: z.literal(AuditActorKind.System), id: id.optional() }).strict(),
  z.object({ kind: z.literal(AuditActorKind.Unverified) }).strict(),
]);
const accountingPosition = z.int().nonnegative();
const currentAccounting = z.discriminatedUnion('status', [
  z.object({
    status: z.literal('current'), checkedAt: utc,
    sequence: accountingPosition, generation: accountingPosition,
    state: z.enum(['held', 'settled', 'unknown', 'not_dispatched']),
    heldCents: z.int().nonnegative(), settledCents: z.int().nonnegative().nullable(),
  }).strict(),
  z.object({
    status: z.literal('applying'), checkedAt: utc,
    sequence: accountingPosition.optional(), generation: accountingPosition.optional(),
  }).strict(),
  z.object({ status: z.literal('unavailable'), checkedAt: utc }).strict(),
]);
/** Reject private or unrecognised fields in a single piece of evidence. */
export const auditRecordSchema = z.object({
  routineState: z.enum(['due', 'skipped', 'missed', 'admitted', 'prepared', 'send_uncertain',
    'stop_requested', 'finished']).optional(),
  routineFinishOutcome: z.enum(['succeeded', 'failed', 'cancelled', 'interrupted']).optional(),
  routineSettled: z.boolean().optional(),
  maintenanceAction: z.enum(['due', 'prepared', 'refused', 'missed', 'no_changes']).optional(),
  maintenanceScopeKind: z.literal('person').optional(),
  maintenanceScopeId: digest.optional(), maintenanceMemberId: id.optional(),
  maintenanceReference: id.optional(), maintenanceRootId: digest.optional(),
  maintenanceAllowanceCents: z.int().nonnegative().safe().optional(),
  delegationAccess: z.enum(['visible', 'restricted']).optional(),
  delegationId: id.optional(), parentDelegationId: id.optional(), rootId: id.optional(),
  assistantId: id.optional(), delegationGeneration: z.int().positive().optional(),
  executionOutcome: z.enum(['completed', 'failed', 'cancelled']).optional(),
  executionReason: z.string().regex(/^[a-z][a-z0-9_]{1,63}$/u).optional(),
  moneyStatus: z.literal('unavailable').optional(),
  effectStatus: z.literal('unavailable').optional(),
  joinStatus: z.enum(['current', 'unavailable']).optional(),
  startEventId: id.optional(), startPosition: z.int().positive().optional(),
  terminalEventId: id.optional(), terminalPosition: z.int().positive().optional(),
  parentConversationId: id.optional(), childConversationId: id.optional(),
  resultEventId: id.optional(), publicationKind: z.enum(['final', 'interim']).optional(),
  taskHref: z.union([
    z.string().regex(/^\/workspace\?conversation=[\w:.-]{1,300}$/u),
    z.string().regex(/^\/api\/memory\/[a-f0-9]{64}\/maintenance$/u),
  ]).optional(),
  currentAccounting: currentAccounting.optional(),
  computerId: id.optional(), generation: z.int().positive().optional(),
  takeoverId: id.optional(), leaseId: id.optional(),
  affectedTurnCount: z.int().nonnegative().optional(),
  requesterEventId: id.optional(),
  memberId: id.optional(), invitationId: id.optional(),
  operation: z.enum(['invite', 'join', 'remove', 'role_change', 'transfer_intent',
    'appointment', 'ownership_confirmation', 'step_down']).optional(),
  previousRole: z.enum(['owner', 'admin', 'member']).optional(),
  newRole: z.enum(['owner', 'admin', 'member']).optional(),
  appointmentId: id.optional(),
  progress: z.object({
    readModel: z.enum(['current', 'applying']),
    iam: z.enum(['current', 'applying']),
    checkedAt: utc,
  }).strict().optional(),
  role: z.enum(['owner', 'admin', 'member']).optional(),
  recordedAt: z.iso.datetime({ offset: true }).optional(),
  actor: actor.optional(), commandRef: digest.optional(),
  savedOutcome: z.enum(['settled', 'released']).optional(),
  eventId: id, type: id, position: z.number().int().positive(),
  source: z.enum(['decision', 'gateway', 'computer', 'authoritative']),
  status: z.enum(['allow', 'ask', 'deny', 'success', 'error', 'unknown', 'not_dispatched', 'recorded']),
  reason: z.enum([...Object.values(auditReasons), 'Recorded reason withheld']).optional(), amountCents: z.number().int().nonnegative().safe().optional(),
}).strict();
/** Keep a decision and its reported outcome together with the evidence the viewer can read. */
export const auditRowSchema = z.object({
  id, requestId: id.optional(), permitId: id.optional(), conversationId: id.optional(), turnId: id.optional(),
  requesterId: id.optional(), contextDigest: z.string().regex(/^[a-f0-9]{64}$/u).optional(),
  decision: z.enum(['allow', 'ask', 'deny', 'not_recorded']),
  outcome: z.enum(['success', 'error', 'unknown', 'not_dispatched', 'recorded']),
  reservedCents: z.number().int().nonnegative().safe().optional(), settledCents: z.number().int().nonnegative().safe().optional(),
  records: z.array(auditRecordSchema),
  hasMoreEvidence: z.boolean().optional(),
}).strict();
/** Return the next position only when the reader can ask for an older page. */
export const auditResponseSchema = z.object({ rows: z.array(auditRowSchema), nextBefore: z.number().int().positive().optional() }).strict();
/** Check search fields and limit the number of history entries requested at once. */
export const auditFilterSchema = z.object({
  before: z.coerce.number().int().positive().safe().optional(),
  limit: z.coerce.number().int().min(1).max(50).default(20),
  from: utc.optional(), to: utc.optional(),
  type: z.enum(['decision', 'effect', 'approval', 'mcp', 'connection', 'egress',
    'takeover', 'team', 'ownership', 'assistant', 'grant', 'budget', 'tool',
    'credential', 'security', 'gateway', 'agent', 'member', 'computer', 'silo',
    'conversation', 'delegation', 'memory', 'provider', 'model', 'routine']).optional(),
  family: z.enum(['members', 'tools', 'spending', 'memory', 'routines']).optional(),
  actorId: id.optional(),
  outcome: z.enum(['success', 'error', 'unknown', 'not_dispatched', 'recorded']).optional(),
  reference: id.optional(),
  requestId: id.optional(), turnId: id.optional(),
  decision: z.enum(['allow', 'ask', 'deny']).optional(),
}).strict();
/** Limit how much evidence the browser can request for one entry. */
export const auditDetailFilterSchema = z.object({
  before: z.coerce.number().int().positive().safe().optional(),
  limit: z.coerce.number().int().min(1).max(50).default(20),
}).strict();
/** Keep each page of supporting evidence tied to the selected history entry. */
export const auditDetailSchema = z.object({
  id, records: z.array(auditRecordSchema),
  nextBefore: z.number().int().positive().optional(),
}).strict();
/** Describe a history entry and the initial evidence shown in the list. */
export type AuditRow = z.infer<typeof auditRowSchema>;
/** Describe a public record with only the fields its source can supply. */
export type AuditRecord = z.infer<typeof auditRecordSchema>;
/** Let a caller omit the page size and use the default history limit. */
export type AuditFilter = Omit<z.infer<typeof auditFilterSchema>, 'limit'> & {
  /** Request up to fifty entries on a page. */
  limit?: number
};
/** Carry the checked page size when loading evidence for one entry. */
export type AuditDetailFilter = z.infer<typeof auditDetailFilterSchema>;
