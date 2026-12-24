/** @file Check the member directory, account details and changes made by administrators. */

import { z } from 'zod';

import { welcomeStartedDataSchema } from '@opencrane/events';
import { recordIdSchema } from '@opencrane/events-fields/ids';
import {
  MemberRole,
  memberRoleSchema,
  membershipSourceSchema,
  personalAssistantChoiceSchema,
} from '@opencrane/events-people-membership';
import { onboardingEntrySchema } from '@opencrane/protocol-agents-onboarding/progress';
import { memberStateSchema } from '@opencrane/protocol-people-updates';

import { appendReceiptSchema } from '@opencrane/protocol-record-receipts';

const memberId = recordIdSchema;
const integer = z.int();
const sequence = integer.nonnegative();
const positiveSequence = integer.positive();
const text = z.string();
const requiredText = text.min(1);
const noFilter = '';
const maximumSearchLength = 100;
const maximumPageSize = 50;
const defaultPageSize = 20;
const maximumEmailLength = 254;
const maximumReasonLength = 100;

/** Distinguish a completed read from an update in progress or a missing result. */
const Progress = {
  Current: 'current',
  Applying: 'applying',
  Unavailable: 'unavailable',
  NotRequired: 'not_required',
} as const;

/** Only a recorded change can supply an invitation or role receipt. */
const ChangeResult = {
  Recorded: 'recorded',
  Refused: 'refused',
  NotFound: 'not_found',
} as const;

/** Keep each invitation or role receipt tied to its recorded event. */
const MemberEvent = {
  Invited: 'member.invited',
  Refused: 'member.command_refused',
  RoleChanged: 'member.role_changed',
} as const;

const missingFilter = z.literal(noFilter);
const cursor = memberId.or(missingFilter);
const trimmed = text.trim();
const search = trimmed.max(maximumSearchLength);
const requestedRows = z.coerce.number();
const rowCount = requestedRows.int();
const positiveRows = rowCount.min(1);
const pageSize = positiveRows.max(maximumPageSize);

/** Read the first page when the caller supplies neither an earlier member nor a search. */
export const memberPageQuerySchema = z.strictObject({
  after: cursor.default(noFilter),
  q: search.default(noFilter),
  limit: pageSize.default(defaultPageSize),
});

const headerPermissions = z.strictObject({
  changeRole: z.literal(false),
  remove: z.literal(false),
  manageOwnership: z.boolean(),
});
const managementPermissions = headerPermissions.extend({
  changeRole: z.boolean(),
  remove: z.boolean(),
});

/** Keep role changes and removal unavailable until the member details have been checked. */
export const memberHeaderSchema = z.strictObject({
  memberId,
  displayName: text.nullable(),
  role: memberRoleSchema,
  permissions: headerPermissions,
});

/** Limit the groups shown for a person in the directory and on their account page. */
export const memberGroupLimit = 100;

const group = z.strictObject({
  groupId: memberId,
  name: text,
  membershipSource: membershipSourceSchema,
});
const publicGroup = group.omit({ groupId: true });
const accountGroups = z.array(publicGroup);
const groupList = accountGroups.max(memberGroupLimit);
const steps = onboardingEntrySchema.shape.next.enum;
const nextStep = z.enum([steps.survey, steps.persona]);

/** Show a person's account and outstanding welcome step without exposing group identifiers. */
export const accountResponseSchema = z.strictObject({
  name: requiredText.nullable(),
  email: requiredText.nullable(),
  provider: requiredText,
  role: memberHeaderSchema.shape.role,
  groups: groupList.nullable(),
  assistant: welcomeStartedDataSchema.shape.assignmentStatus,
  next: nextStep.nullable(),
});

/** Details that the signed-in person may read about their own account. */
export type AccountResponse = z.infer<typeof accountResponseSchema>;

const directoryHeader = memberHeaderSchema.omit({ permissions: true });
const directoryGroups = z.array(group);
const joined = memberStateSchema.shape.status.enum.joined;

/** Include active members and their groups without exposing management permissions. */
export const memberDirectoryRowSchema = directoryHeader.extend({
  email: text,
  status: z.literal(joined),
  joinedAt: z.iso.datetime(),
  groups: directoryGroups.max(memberGroupLimit),
});

const unavailable = z.strictObject({ status: z.literal(Progress.Unavailable) });

/** Bind a management action to the membership and ownership versions the reviewer saw. */
export const memberDetailSchema = memberDirectoryRowSchema.extend({
  permissions: managementPermissions,
  memberSequence: sequence,
  ownershipSequence: sequence,
  personalAssistant: unavailable,
  rejoinedAt: unavailable,
});

/** Ownership must be transferred separately from an invitation or a role change. */
const assignableRole = z.enum([MemberRole.Member, MemberRole.Admin]);
const recorded = z.literal(ChangeResult.Recorded);
const recordedAt = z.iso.datetime({ offset: true });

/** Require the current member version before asking for a different role. */
export const memberRoleCommandSchema = z.strictObject({
  commandId: memberId,
  expectedSequence: sequence,
  newRole: assignableRole,
});

/** Identify the saved change and its new role before the directory catches up. */
export const memberRoleReceiptSchema = z.strictObject({
  status: recorded,
  commandId: memberId,
  changeId: memberId,
  type: z.literal(MemberEvent.RoleChanged),
  sequence: positiveSequence,
  recordedAt,
  memberId,
  newRole: assignableRole,
});

const RoleEffect = {
  Changed: 'role_changed',
  BecameOwner: 'none_target_became_owner',
} as const;
const updateProgress = z.enum([Progress.Applying, Progress.Current]);
const contentProgress = z.enum([Progress.Current, Progress.Applying]);

/** Tell the caller when ownership took precedence over the saved role change. */
export const memberRoleStatusSchema = memberRoleReceiptSchema.extend({
  effect: z.enum(Object.values(RoleEffect)),
  projection: z.strictObject({ content: updateProgress, iam: updateProgress }),
});

const pendingAccess = 'access_applying';

/** Ask the browser to wait while the permission service applies a change. */
export const memberAccessApplyingSchema = z.strictObject({ status: z.literal(pendingAccess) });

/** Read the reason for a conflicting update when the caller is allowed to see it. */
export const memberChangeConflictSchema = z.object({ reason: text.optional() });

/** Accept only the command, membership position and revision from the reviewed departure. */
const removalBody = z.object({
  commandId: recordIdSchema,
  expectedSequence: z.int().nonnegative().safe(),
  reviewRevision: z.string().regex(/^[a-f0-9]{64}$/u),
}).strict();
export { removalBody as memberRemovalCommandSchema };

const revoked = 'revoked';
const removalProgress = z.object({ iam: updateProgress, content: updateProgress });

/** Record the time of removal separately from progress in the two read systems. */
export const memberRemovalReceiptSchema = z.object({
  status: recorded,
  removedAt: z.iso.datetime(),
  access: z.literal(revoked),
  projection: removalProgress.optional(),
});

/** Evidence that access was revoked at the recorded time. */
export type MemberRemovalReceipt = z.infer<typeof memberRemovalReceiptSchema>;

const count = z.strictObject({
  status: z.enum([Progress.Current, Progress.Applying, Progress.Unavailable]),
  value: sequence.nullable(),
});
const rows = z.array(memberDirectoryRowSchema);

/** Keep directory rows, totals and invitation permission at the time of the same check. */
export const memberDirectorySchema = z.strictObject({
  rows: rows.max(maximumPageSize),
  next: memberId.nullable(),
  counts: z.strictObject({
    members: count,
    groups: count,
    pendingInvitations: count,
    acceptedInvitations: count,
  }),
  checkedAt: z.iso.datetime(),
  projection: z.strictObject({ content: contentProgress }),
  permissions: z.strictObject({ invite: z.boolean() }),
});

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

const email = z.email();
const invitationEmail = email.max(maximumEmailLength);
const confirmOnAcceptance = 'confirmation_on_acceptance';
const confirmationMessage = 'The person is confirmed when they accept the invitation.';

/** Check an address before a reviewer prepares the invitation. */
export const invitationEmailInputSchema = z.strictObject({ email: invitationEmail });

/** Explain why an address can be confirmed only after a person accepts the invitation. */
export const invitationEmailSchema = z.strictObject({
  status: z.literal(confirmOnAcceptance),
  email: invitationEmail,
  message: z.literal(confirmationMessage),
});

/** Compare invitation addresses without surrounding spaces or case differences. */
function normaliseEmail(value: string)
{
  const address = value.trim();
  return address.toLowerCase();
}
const boundedAddress = trimmed.max(maximumEmailLength);
const printableAddress = boundedAddress.regex(/^[\x20-\x7e]+$/u);
const normalisedAddress = printableAddress.transform(normaliseEmail);
const invitationAddress = normalisedAddress.pipe(email);

/** Bind the proposed role and assistant to the reviewed membership version. */
export const invitationCommandSchema = z.strictObject({
  commandId: memberId,
  memberId,
  email: invitationAddress,
  expectedSequence: sequence,
  role: assignableRole,
  personalAssistant: personalAssistantChoiceSchema,
});

/** Look up a command only for the member named by its caller. */
export const invitationStatusParamsSchema = z.strictObject({ memberId, commandId: memberId });

const inviteByLink = 'link_only';
const invitationResult = z.strictObject({
  status: appendReceiptSchema.shape.status,
  memberId,
  invitationId: memberId,
  sequence: positiveSequence,
  createdAt: recordedAt,
  expiresAt: recordedAt.optional(),
  email,
  role: memberRoleSchema,
  personalAssistant: personalAssistantChoiceSchema,
  delivery: z.literal(inviteByLink),
  link: z.url(),
});

const invitationEvents = z.enum([MemberEvent.Invited, MemberEvent.Refused]);
const invitationReason = text.max(maximumReasonLength);
const invitationProgress = z.strictObject({
  content: contentProgress,
  iam: z.literal(Progress.NotRequired),
});

/** Keep the saved result and progress separate from a refusal or a missing command. */
export const invitationChangeSchema = z.strictObject({
  status: z.enum(Object.values(ChangeResult)),
  commandId: memberId,
  changeId: memberId.optional(),
  type: invitationEvents.optional(),
  sequence: positiveSequence.optional(),
  recordedAt: recordedAt.optional(),
  reason: invitationReason.optional(),
  projection: invitationProgress.optional(),
  result: invitationResult.optional(),
});
