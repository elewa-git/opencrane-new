/** @file Register changes to the organisation, its members and its teams in catalogue order. */
import { z } from 'zod';

import { event } from '@opencrane/events-definitions';
import { data } from '@opencrane/events-envelope/fields';
import type { EventEnvelope } from '@opencrane/events-envelope/types';
import { recordIdSchema } from '@opencrane/events-fields/ids';
import { OwnershipEventType } from '@opencrane/events-people-ownership';

import {
  MemberRole,
  bootstrapOwnerId,
  memberInvitedDataSchema,
  memberJoinedDataSchema,
  memberRemovedDataSchema,
  memberRoleChangedDataSchema,
  orgCreatedDataSchema,
  siloOwnerBootstrappedDataSchema,
  TeamMembershipEvent,
  teamCreated,
  teamCreatedDataSchema,
  teamMemberAddedDataSchema,
  teamMemberRemovedDataSchema,
} from './membership.ts';

/** Record which membership request the service had to refuse. */
export const MemberOperation = {
  /** Ask a person to join this organisation. */
  Invite: 'invite',
  /** Accept an invitation issued by this organisation. */
  Join: 'join',
} as const;

/** Explain a rejected membership command without disclosing the original invitation. */
export const MemberRefusal = {
  /** The caller cannot perform the requested operation. */
  AccessRefused: 'access_refused',
  /** The invitation does not match the intended member. */
  IdentityMismatch: 'identity_mismatch',
  /** The invited person already belongs to the organisation. */
  AlreadyMember: 'already_member',
  /** The member lost access after an earlier request. */
  AccessRemoved: 'access_removed',
  /** Another change reached the event store first. */
  ConcurrentChange: 'concurrent_change',
  /** The signed-in person cannot use this invitation. */
  WrongIdentity: 'wrong_identity',
  /** The supplied reference does not identify a saved invitation. */
  UnknownInvitation: 'unknown_invitation',
  /** The invitation expired before acceptance. */
  ExpiredInvitation: 'expired_invitation',
  /** The invitation predates the required identity check. */
  UnboundInvitation: 'unbound_invitation',
  /** The invitation can no longer be accepted. */
  InvitationNotPending: 'invitation_not_pending',
  /** The person who invited this member can no longer do so. */
  InviterAuthorityEnded: 'inviter_authority_ended',
  /** A separate change to the ownership list is required. */
  OwnershipStreamRequired: 'ownership_stream_required',
  /** The caller must sign in before continuing. */
  SignInAgain: 'sign_in_again',
  /** The supplied email address cannot be used. */
  UnsupportedEmail: 'unsupported_email',
} as const;

/** Identify changes to membership and the associated audit records. */
export const MemberEvent = {
  /** The service finished the approved removal actions. */
  DepartureCompleted: 'member.departure_cleanup_completed',
  /** The service refused to invite or admit a person. */
  CommandRefused: 'member.command_refused',
  /** The first owner joined through the installation process. */
  OwnerBootstrapped: 'silo.owner_bootstrapped',
  /** An administrator invited a person without granting membership. */
  Invited: 'member.invited',
  /** The intended person accepted an invitation. */
  Joined: 'member.joined',
  /** An administrator changed an existing membership role. */
  RoleChanged: 'member.role_changed',
  /** A member left the organisation and lost access. */
  Removed: 'member.removed',
} as const;

const operations = Object.values(MemberOperation);
const refusalReasons = Object.values(MemberRefusal);
const text = z.string();
const commandDigest = text.regex(/^[a-f0-9]{64}$/u);

/** Check a refused invitation or join request without saving the original input. */
export const memberCommandRefusedSchema = z.strictObject({
  memberId: recordIdSchema,
  originalCommandDigest: commandDigest,
  invitationId: recordIdSchema.optional(),
  operation: z.enum(operations),
  inputDigest: commandDigest,
  reason: z.enum(refusalReasons),
});

const maxActionsPerSection = 100;
const references = z.array(recordIdSchema);
const completedActions = references.max(maxActionsPerSection);
const departureSections = z.strictObject({
  groups: completedActions,
  grants: completedActions,
  assistant: completedActions,
  computer: completedActions,
});

/** Record which changes finished after a reviewed member removal. */
export const departureCleanupCompletedSchema = z.strictObject({
  memberId: recordIdSchema,
  removalId: recordIdSchema,
  sections: departureSections,
});

const installationIdentity = { issuer: 'https://idp.example.com', sub: 'alice' };
const firstOwner: z.output<typeof siloOwnerBootstrappedDataSchema> = {
  memberId: bootstrapOwnerId,
  email: 'alice@example.com',
  displayName: 'Alice',
  role: MemberRole.Owner,
  identity: installationIdentity,
};
const invitation = {
  memberId: 'mem_2',
  email: 'bob@example.com',
  role: MemberRole.Member,
  invitedBy: 'mem_1',
  invitationId: 'inv_1',
  invitedIdentity: { issuer: 'https://idp.example.com', sub: 'bob' },
  expiresAt: '2026-11-01T00:00:00Z',
};
const acceptance = {
  memberId: 'mem_1',
  email: 'alice@example.com',
  displayName: 'Alice',
  role: MemberRole.Member,
};
const promotion = {
  memberId: 'mem_1',
  previousRole: MemberRole.Member,
  newRole: MemberRole.Admin,
  changedBy: 'mem_2',
};
const removal = { memberId: 'mem_1', removedBy: 'mem_2' };
const departure = {
  memberId: 'mem_2',
  removalId: 'removal_1',
  sections: {
    groups: ['removed_1'],
    grants: ['revoked_1'],
    assistant: ['inactive_1'],
    computer: ['suspended_1'],
  },
};
const refusal = {
  memberId: 'mem_2',
  originalCommandDigest: 'b'.repeat(64),
  operation: MemberOperation.Invite,
  inputDigest: 'a'.repeat(64),
  reason: MemberRefusal.AccessRefused,
};
const organisation = { orgName: 'Acme Ltd' };
const team = { teamId: 'team_1', name: 'Sales', createdBy: 'mem_1' };
const addedToTeam = { teamId: 'team_1', memberId: 'mem_1', addedBy: 'mem_2' };
const removedFromTeam = { teamId: 'team_1', memberId: 'mem_1', removedBy: 'mem_2' };

const memberStream = 'member';
const auditStream = 'memberaudit';
const teamStream = 'team';

/** Keep the saved membership records and their examples in catalogue order. */
export const identityEvents = [
  event(MemberEvent.DepartureCompleted, auditStream,
    'A reviewed departure finished its supported cleanup.',
    departureCleanupCompletedSchema, departure),
  event(MemberEvent.CommandRefused, auditStream,
    'A trusted invitation request was refused.',
    memberCommandRefusedSchema, refusal),
  event(MemberEvent.OwnerBootstrapped, memberStream,
    'The installation token admitted the first owner.',
    siloOwnerBootstrappedDataSchema, firstOwner),
  event('org.created', 'org',
    'A new silo (customer organisation) was installed.',
    orgCreatedDataSchema, organisation),
  event(MemberEvent.Invited, memberStream,
    'An admin invited someone to join.',
    memberInvitedDataSchema, invitation),
  event(MemberEvent.Joined, memberStream,
    'An invitation was accepted and the person became a member.',
    memberJoinedDataSchema, acceptance),
  event(MemberEvent.RoleChanged, memberStream,
    "An admin changed a member's role.",
    memberRoleChangedDataSchema, promotion),
  event(MemberEvent.Removed, memberStream,
    'An admin removed a member from the silo.',
    memberRemovedDataSchema, removal),
  event(teamCreated, teamStream,
    'An admin created a team.',
    teamCreatedDataSchema, team),
  event(TeamMembershipEvent.Added, teamStream,
    'An admin added a member to a team.',
    teamMemberAddedDataSchema, addedToTeam),
  event(TeamMembershipEvent.Removed, teamStream,
    'An admin removed a member from a team.',
    teamMemberRemovedDataSchema, removedFromTeam),
];

/** Stand in for the role of someone who has been removed, so that they hold none. */
export const noMembership = '';

/** Read only changes that set or remove a role. An invitation grants no membership. */
export function legacyMemberRole(event: EventEnvelope): string | undefined
{
  if (event.type === OwnershipEventType.Confirmed)
    return MemberRole.Owner;
  if (event.type === MemberEvent.Removed)
    return noMembership;
  if (event.type === MemberEvent.Joined || event.type === MemberEvent.OwnerBootstrapped)
    return text.parse(data(event)['role']);
  if (event.type === MemberEvent.RoleChanged)
    return text.parse(data(event)['newRole']);

  return undefined;
}
