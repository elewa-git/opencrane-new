/** @file Check which membership records can change a saved role or finish a departure. */
import assert from 'node:assert/strict';
import { it } from 'vitest';
import { ZodError } from 'zod';

import type { EventPayload } from '@opencrane/events-definitions/types';
import type { EventEnvelope } from '@opencrane/events-envelope/types';

import {
  departureCleanupCompletedSchema,
  identityEvents,
  legacyMemberRole,
  memberCommandRefusedSchema,
} from '../src/records.ts';

const invited = 'member.invited';
const joined = 'member.joined';
const installed = 'silo.owner_bootstrapped';
const changed = 'member.role_changed';
const confirmed = 'member.ownership_confirmed';
const removed = 'member.removed';
const roleExamples = { Owner: 'owner', Earlier: 'earlier-role' } as const;

function stored(type: string, data: EventPayload): EventEnvelope
{
  return {
    id: 'event_1',
    type,
    source: 'service',
    time: '2026-10-01T12:00:00Z',
    subject: 'member-sam',
    silo: 'organisation',
    correlation: {},
    data,
  };
}

function readsOnlyAcceptedRoles()
{
  const role = { role: roleExamples.Earlier, note: 'old record' };
  const promotion = { role: roleExamples.Owner, newRole: roleExamples.Earlier };
  assert.equal(legacyMemberRole(stored(invited, role)), undefined);
  assert.equal(legacyMemberRole(stored(joined, role)), roleExamples.Earlier);
  assert.equal(legacyMemberRole(stored(installed, role)), roleExamples.Earlier);
  assert.equal(legacyMemberRole(stored(changed, promotion)), roleExamples.Earlier);
  assert.equal(legacyMemberRole(stored(confirmed, role)), roleExamples.Owner);
  assert.equal(legacyMemberRole(stored(removed, role)), '');
}

function rejectsNonTextRoles()
{
  const wrong = { role: 5, newRole: false };
  for (const type of [joined, installed, changed])
  {
    const event = stored(type, wrong);
    function read()
    {
      legacyMemberRole(event);
    }
    assert.throws(read, ZodError);
  }
}

const invite = 'invite';
const denied = 'access_refused';
const refusal = {
  memberId: 'sam',
  originalCommandDigest: 'f'.repeat(64),
  operation: invite,
  inputDigest: 'a'.repeat(64),
  reason: denied,
};

function keepsPrivateFieldsOut()
{
  assert.deepEqual(memberCommandRefusedSchema.parse(refusal), refusal);
  const failures = [
    { ...refusal, email: 'sam@example.org' },
    { ...refusal, inputDigest: 'private-text' },
    { ...refusal, memberId: 'unsafe.*' },
  ];
  for (const record of failures)
  {
    const result = memberCommandRefusedSchema.safeParse(record);
    assert.equal(result.success, false);
  }
}

function boundsDepartureSections()
{
  const groups = Array<string>(100);
  groups.fill('group_1');
  const sections = { groups, grants: [], assistant: [], computer: [] };
  const completed = { memberId: 'sam', removalId: 'removal_1', sections };
  assert.deepEqual(departureCleanupCompletedSchema.parse(completed), completed);
  groups.push('group_101');
  const excess = departureCleanupCompletedSchema.safeParse(completed);
  assert.equal(excess.success, false);
}

it('keeps invitations distinct from accepted roles and removals', readsOnlyAcceptedRoles);
it('rejects malformed roles instead of treating them as removals', rejectsNonTextRoles);
it('accepts command digests and refuses private invitation data', keepsPrivateFieldsOut);
it('limits each list of completed departure actions', boundsDepartureSections);

/** Pin the three records older installations replay when rebuilding a team. */
function teamChangesInOrder()
{
  const teamStream = 'team';
  const names: string[] = [];
  for (const entry of identityEvents)
  {
    if (entry.stream === teamStream)
      names.push(entry.type);
  }
  const recorded = ['team.created', 'team.member_added', 'team.member_removed'];
  assert.deepEqual(names, recorded);
}

it('registers the original team events on the team stream in order', teamChangesInOrder);
