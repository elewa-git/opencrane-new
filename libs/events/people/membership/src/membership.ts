/** @file Check the records that create an organisation and change membership or team access. */
import { z } from 'zod';

import { hasNoNul, id, reasonCodeSchema } from '@opencrane/events-fields';

/** Describe the role recorded for a member. An invitation alone grants no access. */
export const MemberRole = {
  /** Identify the person who owns the organisation. */
  Owner: 'owner',
  /** Identify a member appointed to administer the organisation. */
  Admin: 'admin',
  /** Record membership without an owner or administrator role. */
  Member: 'member',
} as const;

/** Tell a reader where a team's list of members is managed. */
export const MembershipSource = {
  /** The organisation manages the list in OpenCrane. */
  Local: 'local',
  /** The organisation's identity provider supplies the list. */
  IdentityProvider: 'identity_provider',
} as const;

/** Keep the requested assistant setup with both the invitation and its acceptance. */
export const PersonalAssistantChoice = {
  /** Request a personal assistant when the person joins. */
  Provision: 'provision',
  /** Allow the person to join without requesting an assistant. */
  None: 'none',
} as const;

/** Check a role before saving or displaying a membership change. */
export const memberRoleSchema = z.enum(Object.values(MemberRole));

/** Check whether a team is managed locally or by the identity provider. */
export const membershipSourceSchema = z.enum(Object.values(MembershipSource));

/** Reject assistant choices that the membership flow cannot honour. */
export const personalAssistantChoiceSchema = z.enum(Object.values(PersonalAssistantChoice));

const identity = z.strictObject({ issuer: z.url(), sub: id });
const expiry = z.iso.datetime({ offset: true });
const text = z.string();
const reviewRevision = text.regex(/^[a-f0-9]{64}$/u);

/** Keep the name supplied when the organisation first installed its silo. */
export const orgCreatedDataSchema = z.strictObject({ orgName: id });

/** Read new invitations and older records without an identity or expiry time. */
export const memberInvitedDataSchema = z.strictObject({
  memberId: id,
  email: z.email(),
  role: memberRoleSchema,
  invitedBy: id,
  invitationId: id,
  // Older invitations replay, but the acceptance command requires both fields.
  invitedIdentity: identity.optional(),
  expiresAt: expiry.optional(),
  personalAssistant: personalAssistantChoiceSchema.optional(),
});

/** Check who accepted an invitation and retain records that predate identity binding. */
export const memberJoinedDataSchema = z.strictObject({
  memberId: id,
  email: z.email(),
  displayName: id,
  role: memberRoleSchema,
  invitationId: id.optional(),
  personalAssistant: personalAssistantChoiceSchema.optional(),
  identity: identity.optional(),
});

/** Identify the first owner admitted with the installation token. */
export const bootstrapOwnerId = 'bootstrap-owner';

const installationFields = memberJoinedDataSchema.omit({
  invitationId: true,
  personalAssistant: true,
});

/** Require a verified identity for the first owner without accepting an invitation. */
export const siloOwnerBootstrappedDataSchema = installationFields.extend({
  memberId: z.literal(bootstrapOwnerId),
  role: z.literal(MemberRole.Owner),
  identity,
});

/** Record both roles and the person who made the change. */
export const memberRoleChangedDataSchema = z.strictObject({
  memberId: id,
  previousRole: memberRoleSchema,
  newRole: memberRoleSchema,
  changedBy: id,
});

/** Keep the removal reason and review revision when the writer supplied them. */
export const memberRemovedDataSchema = z.strictObject({
  memberId: id,
  removedBy: id,
  reason: reasonCodeSchema.optional(),
  reviewRevision: reviewRevision.optional(),
});

/** Recognise the event that establishes a team and its original name. */
export const teamCreated = 'team.created';

/** Recognise a change to a team’s members when indexing or reading their access. */
export const teamMembershipEventPrefix = 'team.member_';

/** Name the streams used to check a person’s current membership. */
export const MembershipStream = {
  /** Read a person’s membership of the organisation. */
  Member: 'member',
  /** Read changes to a team and the people who belong to it. */
  Team: 'team',
} as const;

/** Distinguish the two records that change an existing team’s membership. */
export const TeamMembershipEvent = {
  /** Grant the named member a place on this team. */
  Added: `${teamMembershipEventPrefix}added`,
  /** End the named member’s current membership of this team. */
  Removed: `${teamMembershipEventPrefix}removed`,
} as const;

/** Check whether access depends on the affected member as well as the team. */
export function changesTeamMembership(type: string): boolean
{
  return type === TeamMembershipEvent.Added || type === TeamMembershipEvent.Removed;
}

/** Identify a new team and where its membership is managed. */
export const teamCreatedDataSchema = z.strictObject({
  teamId: id,
  name: id.refine(hasNoNul),
  createdBy: id,
  membershipSource: membershipSourceSchema.optional(),
});

/** Identify who added a member and whether a directory supplied the change. */
export const teamMemberAddedDataSchema = z.strictObject({
  teamId: id,
  memberId: id,
  addedBy: id,
  membershipSource: membershipSourceSchema.optional(),
});

/** Identify the team, the departing member and who removed them. */
export const teamMemberRemovedDataSchema = z.strictObject({
  teamId: id,
  memberId: id,
  removedBy: id,
});
