import { expect, test } from 'vitest';
import { memberStateTypes } from '../src/checks/member-state-types.ts';

function preservesMembershipChanges() {
  expect(memberStateTypes).toEqual([
    'member.joined',
    'silo.owner_bootstrapped',
    'member.role_changed',
    'member.removed',
    'member.ownership_confirmed',
  ]);
}

test('includes ownership confirmation when checking a member’s access', preservesMembershipChanges);
