import { welcomeStartedDataSchema } from '@opencrane/events';
import { recordIdSchema } from '@opencrane/events/ids';
import {
  memberRoleSchema,
  membershipSourceSchema,
  personalAssistantChoiceSchema,
} from '@opencrane/events-people-membership';
import { z } from 'zod';

const memberId = recordIdSchema;
export const memberPageQuerySchema = z.object({
  after: memberId.or(z.literal('')).default(''),
  q: z.string().trim().max(100).default(''),
  limit: z.coerce.number().int().min(1).max(50).default(20),
}).strict();
const headerPermissions = z.object({
  changeRole: z.literal(false),
  remove: z.literal(false),
  manageOwnership: z.boolean(),
}).strict();
const managementPermissions = headerPermissions.extend({
  changeRole: z.boolean(), remove: z.boolean(),
}).strict();
export const memberHeaderSchema = z.strictObject({
  memberId,
  displayName: z.string().nullable(),
  role: memberRoleSchema,
  permissions: headerPermissions,
});
export const memberGroupLimit = 100;
const group = z.strictObject({
  groupId: memberId,
  name: z.string(),
  membershipSource: membershipSourceSchema,
});
export const accountResponseSchema = z.strictObject({
  name: z.string().min(1).nullable(),
  email: z.string().min(1).nullable(),
  provider: z.string().min(1),
  role: memberHeaderSchema.shape.role,
  groups: z.array(group.omit({ groupId: true })).max(memberGroupLimit).nullable(),
  assistant: welcomeStartedDataSchema.shape.assignmentStatus,
  next: z.enum(['survey', 'persona']).nullable(),
});
export type AccountResponse = z.infer<typeof accountResponseSchema>;

export const memberDirectoryRowSchema = memberHeaderSchema.omit({ permissions: true }).extend({
  email: z.string(),
  status: z.literal('joined'),
  joinedAt: z.iso.datetime(),
  groups: z.array(group).max(memberGroupLimit),
}).strict();
export const memberDetailSchema = memberDirectoryRowSchema.extend({
  permissions: managementPermissions,
  memberSequence: z.int().nonnegative(),
  ownershipSequence: z.int().nonnegative(),
  personalAssistant: z.object({ status: z.literal('unavailable') }).strict(),
  rejoinedAt: z.object({ status: z.literal('unavailable') }).strict(),
}).strict();
export const memberRoleCommandSchema = z.object({
  commandId: memberId,
  expectedSequence: z.int().nonnegative(),
  newRole: z.enum(['member', 'admin']),
}).strict();
export const memberRoleReceiptSchema = z.object({
  status: z.literal('recorded'),
  commandId: memberId,
  changeId: memberId,
  type: z.literal('member.role_changed'),
  sequence: z.int().positive(),
  recordedAt: z.iso.datetime({ offset: true }),
  memberId,
  newRole: z.enum(['member', 'admin']),
}).strict();
export const memberRoleStatusSchema = memberRoleReceiptSchema.extend({
  effect: z.enum(['role_changed', 'none_target_became_owner']),
  projection: z.object({
    content: z.enum(['applying', 'current']),
    iam: z.enum(['applying', 'current']),
  }).strict(),
}).strict();

export const memberAccessApplyingSchema = z.strictObject({ status: z.literal('access_applying') });
export const memberChangeConflictSchema = z.object({ reason: z.string().optional() });
/** Accept only the command, membership position and revision from the reviewed departure. */
const removalBody = z.object({
  commandId: recordIdSchema,
  expectedSequence: z.int().nonnegative().safe(),
  reviewRevision: z.string().regex(/^[a-f0-9]{64}$/u),
}).strict();
export { removalBody as memberRemovalCommandSchema };

export const memberRemovalReceiptSchema = z.object({
  status: z.literal('recorded'), removedAt: z.iso.datetime(), access: z.literal('revoked'),
  projection: z.object({ iam: z.enum(['applying', 'current']),
    content: z.enum(['applying', 'current']) }).optional(),
});
export type MemberRemovalReceipt = z.infer<typeof memberRemovalReceiptSchema>;

const count = z.object({
  status: z.enum(['current', 'applying', 'unavailable']),
  value: z.int().nonnegative().nullable(),
}).strict();
export const memberDirectorySchema = z.object({
  rows: z.array(memberDirectoryRowSchema).max(50),
  next: memberId.nullable(),
  counts: z.object({
    members: count, groups: count, pendingInvitations: count, acceptedInvitations: count,
  }).strict(),
  checkedAt: z.iso.datetime(),
  projection: z.object({ content: z.enum(['current', 'applying']) }).strict(),
  permissions: z.object({ invite: z.boolean() }).strict(),
}).strict();

/** Tell the browser whether an invitation produced a membership or needs further attention. */
export const InvitationJoinStatus = {
  /** The server recorded a new membership for this invitation. */
  Joined: 'joined',
  /** A previous acceptance already created this membership. */
  AlreadyJoined: 'already_joined',
  /** The person cannot join with these details. */
  Refused: 'refused',
  /** The server cannot confirm the outcome yet. */
  Unavailable: 'unavailable',
} as const;

/** Keep the browser's entry decision independent of private membership details. */
export const invitationJoinReplySchema = z.object({
  status: z.enum(Object.values(InvitationJoinStatus)),
  reason: z.string().optional(),
});

/** Require a member ID when a caller must verify who joined. Discard unrelated reply fields. */
export const invitationJoinReceiptSchema = z.object({
  status: invitationJoinReplySchema.shape.status.extract([
    InvitationJoinStatus.Joined, InvitationJoinStatus.AlreadyJoined,
  ]),
  memberId,
});

export const invitationEmailInputSchema = z.object({ email: z.email().max(254) }).strict();
export const invitationEmailSchema = z.object({
  status: z.literal('confirmation_on_acceptance'),
  email: z.email().max(254),
  message: z.literal('The person is confirmed when they accept the invitation.'),
}).strict();

function normaliseEmail(value: string) {
  return value.trim().toLowerCase();
}
const invitationAddress = z.string().trim().max(254).regex(/^[\x20-\x7e]+$/u)
  .transform(normaliseEmail).pipe(z.email());
export const invitationCommandSchema = z.strictObject({
  commandId: memberId,
  memberId,
  email: invitationAddress,
  expectedSequence: z.int().nonnegative(),
  role: z.enum(['member', 'admin']),
  personalAssistant: personalAssistantChoiceSchema,
});
export const invitationStatusParamsSchema = z.object({ memberId, commandId: memberId }).strict();

const invitationPosition = z.int();
const invitationSequence = invitationPosition.positive();
const invitationTime = z.iso.datetime({ offset: true });
const invitationResult = z.strictObject({
  status: z.literal('appended'),
  memberId,
  invitationId: memberId,
  sequence: invitationSequence,
  createdAt: invitationTime,
  expiresAt: invitationTime.optional(),
  email: z.email(),
  role: memberRoleSchema,
  personalAssistant: personalAssistantChoiceSchema,
  delivery: z.literal('link_only'),
  link: z.url(),
});

export const invitationChangeSchema = z.strictObject({
  status: z.enum(['recorded', 'refused', 'not_found']),
  commandId: memberId,
  changeId: memberId.optional(),
  type: z.enum(['member.invited', 'member.command_refused']).optional(),
  sequence: invitationSequence.optional(),
  recordedAt: invitationTime.optional(),
  reason: z.string().max(100).optional(),
  projection: z.object({ content: z.enum(['current', 'applying']),
    iam: z.literal('not_required') }).strict().optional(),
  result: invitationResult.optional(),
});
