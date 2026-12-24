/** @file Pin the stored invitation, membership and team formats used during replay. */
import { assert, it } from 'vitest';

import {
  memberInvitedDataSchema,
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
    membershipSource: 'identity_provider',
  };
  assert.deepEqual(teamMemberAddedDataSchema.parse(addition), addition);
  const removal = { teamId: 'team', memberId: 'member', removedBy: 'owner' };
  assert.deepEqual(teamMemberRemovedDataSchema.parse(removal), removal);
  assert.isFalse(teamMemberRemovedDataSchema.safeParse(addition).success);
}

it('keeps invitations from before identity binding readable', readsOldInvitations);
it('checks both roles and the reason for removal', checksMembershipChanges);
it('checks team records without accepting an addition as a removal', checksTeamHistory);
