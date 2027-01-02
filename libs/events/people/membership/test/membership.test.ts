/** @file Pin the stored invitation, membership and team formats used during replay. */
import { assert, it } from 'vitest';

import type { MemberJoinedData } from '../src/membership.types.ts';

import {
  MemberRole,
  MembershipSource,
  PersonalAssistantChoice,
  changesTeamMembership,
  memberInvitedDataSchema,
  memberJoinedDataSchema,
  memberRemovedDataSchema,
  memberRoleChangedDataSchema,
  orgCreatedDataSchema,
  siloOwnerBootstrappedDataSchema,
  teamCreatedDataSchema,
  teamMemberAddedDataSchema,
  teamMemberRemovedDataSchema,
} from '../src/membership.ts';

const roles = { Owner: 'owner', Admin: 'admin', Member: 'member' } as const;
const sources = { Local: 'local', IdentityProvider: 'identity_provider' } as const;
const choices = { Provision: 'provision', None: 'none' } as const;

const invitation = {
  memberId: 'member',
  invitedBy: 'owner',
  email: 'sam@example.org',
  invitationId: 'invite',
  role: roles.Member,
};

function readsOldInvitations()
{
  const saved = memberInvitedDataSchema.parse(invitation);
  assert.deepEqual(saved, invitation);
  const superuser = 'superuser';
  const unsupported = { ...invitation, role: superuser };
  assert.isFalse(memberInvitedDataSchema.safeParse(unsupported).success);
}

function checksMembershipValues()
{
  assert.deepEqual(MemberRole, roles);
  assert.deepEqual(MembershipSource, sources);
  assert.deepEqual(PersonalAssistantChoice, choices);
}

function readsAcceptance()
{
  const earlier: MemberJoinedData = {
    memberId: 'member',
    email: 'sam@example.org',
    displayName: 'Sam',
    role: roles.Member,
  };
  assert.deepEqual(memberJoinedDataSchema.parse(earlier), earlier);
  const current: MemberJoinedData = {
    ...earlier,
    invitationId: 'invite',
    identity: { issuer: 'https://example.org', sub: 'sam' },
    personalAssistant: choices.Provision,
  };
  assert.deepEqual(memberJoinedDataSchema.parse(current), current);
  const unsupported = { ...current, personalAssistant: 'later' };
  assert.isFalse(memberJoinedDataSchema.safeParse(unsupported).success);
}

function requiresInstallationIdentity()
{
  const firstOwner = {
    memberId: 'bootstrap-owner',
    email: 'owner@example.org',
    displayName: 'Sam',
    role: roles.Owner,
    identity: { issuer: 'https://example.org', sub: 'sam' },
  };
  const accepted = siloOwnerBootstrappedDataSchema.parse(firstOwner);
  assert.deepEqual(accepted, firstOwner);

  const invalid = [
    { ...firstOwner, memberId: 'sam' },
    { ...firstOwner, role: roles.Admin },
    { ...firstOwner, identity: undefined },
    { ...firstOwner, identity: { issuer: 'https://example.org', sub: '' } },
    { ...firstOwner, invitationId: 'pending' },
    { ...firstOwner, personalAssistant: choices.None },
  ];
  for (const record of invalid)
  {
    const result = siloOwnerBootstrappedDataSchema.safeParse(record);
    assert.isFalse(result.success);
  }
}

function checksMembershipChanges()
{
  const change = {
    memberId: 'member',
    previousRole: roles.Member,
    newRole: roles.Admin,
    changedBy: 'owner',
  };
  assert.deepEqual(memberRoleChangedDataSchema.parse(change), change);
  const guest = 'guest';
  const invalid = { ...change, previousRole: guest };
  assert.isFalse(memberRoleChangedDataSchema.safeParse(invalid).success);

  const departureCode = 'left_company';
  const removed = { memberId: 'member', removedBy: 'owner', reason: departureCode };
  assert.deepEqual(memberRemovedDataSchema.parse(removed), removed);
  const privateNote = 'Private note about departure';
  const unsafe = { ...removed, reason: privateNote };
  assert.isFalse(memberRemovedDataSchema.safeParse(unsafe).success);
}

function checksTeamHistory()
{
  const organisation = { orgName: 'Example' };
  assert.deepEqual(orgCreatedDataSchema.parse(organisation), organisation);
  const team = { teamId: 'team', name: 'Support', createdBy: 'owner' };
  assert.deepEqual(teamCreatedDataSchema.parse(team), team);
  const invalid = { ...team, name: 'Support\0' };
  assert.isFalse(teamCreatedDataSchema.safeParse(invalid).success);

  const addition = {
    teamId: 'team',
    memberId: 'member',
    addedBy: 'owner',
    membershipSource: sources.IdentityProvider,
  };
  assert.deepEqual(teamMemberAddedDataSchema.parse(addition), addition);
  const removal = { teamId: 'team', memberId: 'member', removedBy: 'owner' };
  assert.deepEqual(teamMemberRemovedDataSchema.parse(removal), removal);
  assert.isFalse(teamMemberRemovedDataSchema.safeParse(addition).success);
}

it('keeps invitations from before identity binding readable', readsOldInvitations);
it('checks both roles and the reason for removal', checksMembershipChanges);
it('checks team records without accepting an addition as a removal', checksTeamHistory);
it('keeps role, source and assistant choices stable on replay', checksMembershipValues);
it('checks accepted invitations from before and after identity binding', readsAcceptance);
it('requires a verified first owner without an invitation', requiresInstallationIdentity);


/** Only the saved addition and removal records can change an existing team’s membership. */
function recogniseMembershipChanges()
{
  assert.isTrue(changesTeamMembership('team.member_added'));
  assert.isTrue(changesTeamMembership('team.member_removed'));
  assert.isFalse(changesTeamMembership('team.created'));
  assert.isFalse(changesTeamMembership('team.member_renamed'));
  assert.isFalse(changesTeamMembership('member.removed'));
}

it('identifies only membership changes for an existing team', recogniseMembershipChanges);
