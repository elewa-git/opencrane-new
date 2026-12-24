/** @file Pin the stored invitation, membership and team formats used during replay. */
import { assert, it } from 'vitest';

import type { MemberJoinedData } from '../src/membership.types.ts';

import {
  MemberRole,
  MembershipSource,
  PersonalAssistantChoice,
  memberInvitedDataSchema,
  memberJoinedDataSchema,
  memberRemovedDataSchema,
  memberRoleChangedDataSchema,
  orgCreatedDataSchema,
  teamCreatedDataSchema,
  teamMemberAddedDataSchema,
  teamMemberRemovedDataSchema,
} from '../src/membership.ts';

const invitation = {
  memberId: 'member',
  invitedBy: 'owner',
  email: 'sam@example.org',
  invitationId: 'invite',
  role: 'member',
};

function readsOldInvitations()
{
  const saved = memberInvitedDataSchema.parse(invitation);
  assert.deepEqual(saved, invitation);
  const unsupported = { ...invitation, role: 'superuser' };
  assert.isFalse(memberInvitedDataSchema.safeParse(unsupported).success);
}

function checksMembershipValues()
{
  const roles = { Owner: 'owner', Admin: 'admin', Member: 'member' };
  const sources = { Local: 'local', IdentityProvider: 'identity_provider' };
  const choices = { Provision: 'provision', None: 'none' };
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
    role: 'member',
  };
  assert.deepEqual(memberJoinedDataSchema.parse(earlier), earlier);
  const current: MemberJoinedData = {
    ...earlier,
    invitationId: 'invite',
    identity: { issuer: 'https://example.org', sub: 'sam' },
    personalAssistant: 'provision',
  };
  assert.deepEqual(memberJoinedDataSchema.parse(current), current);
  const unsupported = { ...current, personalAssistant: 'later' };
  assert.isFalse(memberJoinedDataSchema.safeParse(unsupported).success);
}

function checksMembershipChanges()
{
  const change = {
    memberId: 'member',
    previousRole: 'member',
    newRole: 'admin',
    changedBy: 'owner',
  };
  assert.deepEqual(memberRoleChangedDataSchema.parse(change), change);
  const invalid = { ...change, previousRole: 'guest' };
  assert.isFalse(memberRoleChangedDataSchema.safeParse(invalid).success);

  const removed = { memberId: 'member', removedBy: 'owner', reason: 'left_company' };
  assert.deepEqual(memberRemovedDataSchema.parse(removed), removed);
  const unsafe = { ...removed, reason: 'Private note about departure' };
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
    membershipSource: 'identity_provider' as const,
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
