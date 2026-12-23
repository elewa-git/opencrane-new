import { z } from 'zod';

export const auditReasons = {
  requester_requested: 'Requester asked for control',
  requester_only: 'Only the requester may take control',
  control_conflict: 'Control request conflicts with saved state',
  access_refused: 'Request refused', wrong_identity: 'Invitation is for another account',
  inviter_authority_ended: 'The inviter is no longer an owner or admin',
  identity_mismatch: 'The invitation does not match the intended person',
  already_member: 'The person is already a member',
  access_removed: 'Membership has ended',
  concurrent_change: 'The reviewed information changed',
  unknown_invitation: 'The invitation is unknown or replaced',
  expired_invitation: 'The invitation has expired',
  unbound_invitation: 'The invitation has no verified account or expiry',
  invitation_not_pending: 'The invitation is no longer pending',
  ownership_stream_required: 'Ownership needs the ownership process',
  sign_in_again: 'A recent sign-in with a verified email is required',
  unsupported_email: 'The email address is unsupported',
  model_allowed: 'Model call permitted', policy_allow: 'Tool policy permits this call', policy_block: 'Tool policy blocks this call',
  approval_required: 'Requester approval needed', budget_exhausted: 'Spending cap reached',
  approval_requested: 'Requester approval needed', approval_approved: 'Approval not consumed', approval_used: 'Single-use approval consumed',
  approval_denied: 'Requester declined approval', approval_expired: 'Approval expired', approval_cancelled: 'Approval cancelled',
  approval_outcome_unknown: 'Approval already consumed; outcome unknown',
  request_refused: 'Request refused', authority_unavailable: 'Authority unavailable', settle_timeout: 'Observation missing',
  unknown_cost: 'Tool cost unavailable', unknown_tariff: 'Price unavailable', computer_lost: 'Computer unavailable', effect_without_permit: 'Effect has no matching permission',
  jwt_failed: 'Gateway authentication refused', dispatch_denied: 'Gateway refused dispatch',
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
export const auditRowSchema = z.object({
  id, requestId: id.optional(), permitId: id.optional(), conversationId: id.optional(), turnId: id.optional(),
  requesterId: id.optional(), contextDigest: z.string().regex(/^[a-f0-9]{64}$/u).optional(),
  decision: z.enum(['allow', 'ask', 'deny', 'not_recorded']),
  outcome: z.enum(['success', 'error', 'unknown', 'not_dispatched', 'recorded']),
  reservedCents: z.number().int().nonnegative().safe().optional(), settledCents: z.number().int().nonnegative().safe().optional(),
  records: z.array(auditRecordSchema),
  hasMoreEvidence: z.boolean().optional(),
}).strict();
export const auditResponseSchema = z.object({ rows: z.array(auditRowSchema), nextBefore: z.number().int().positive().optional() }).strict();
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
export const auditDetailFilterSchema = z.object({
  before: z.coerce.number().int().positive().safe().optional(),
  limit: z.coerce.number().int().min(1).max(50).default(20),
}).strict();
export const auditDetailSchema = z.object({
  id, records: z.array(auditRecordSchema),
  nextBefore: z.number().int().positive().optional(),
}).strict();
export type AuditRow = z.infer<typeof auditRowSchema>;
export type AuditRecord = z.infer<typeof auditRecordSchema>;
export type AuditFilter = Omit<z.infer<typeof auditFilterSchema>, 'limit'> & { limit?: number };
export type AuditDetailFilter = z.infer<typeof auditDetailFilterSchema>;
