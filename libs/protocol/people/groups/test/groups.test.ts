import { assert, expect, it } from 'vitest';

import {
  addMemberCommandSchema, createGroupCommandSchema, groupChangeSchema,
  groupRowSchema, groupsResponseSchema, removeMemberCommandSchema,
} from '../src/groups.ts';

// Check the public action and receipt names even if the implementation changes.
const groupExample = {
  Create: 'create',
  Add: 'add',
  Remove: 'remove',
  Appended: 'appended',
} as const;

const sample = {
  groupId: 'sales-team', name: 'Sales team', membershipSource: 'local', position: 0,
  payingGroupId: 'sales-team',
  members: [{ memberId: 'alex-kim', displayName: 'Alex Kim', membershipSource: 'local' }],
  access: { source: 'group_membership', conversationAccess: false,
    personalMemoryAccess: false, grants: [] },
};

function readsGroup()
{
  const upgraded = { ...sample, futureField: true };
  const row = expect(groupRowSchema.parse(upgraded));
  row.toStrictEqual(sample);
  const response = expect(groupsResponseSchema.parse({ rows: [upgraded] }));
  response.toStrictEqual({ rows: [sample] });
}

function protectsPrivateRecords()
{
  const conversation = { ...sample.access, conversationAccess: true };
  const memory = { ...sample.access, personalMemoryAccess: true };
  const invalid = [
    { ...sample, access: conversation }, { ...sample, access: memory },
    { ...sample, membershipSource: 'other' },
  ];
  for (const row of invalid)
    assert.equal(groupRowSchema.safeParse(row).success, false);
}

function checksName()
{
  const fullName = 'a'.repeat(200);
  const expected = { commandId: 'cmd', groupId: 'group', name: fullName };
  const padded = { ...expected, name: '  ' + fullName + '  ' };
  const checked = expect(createGroupCommandSchema.parse(padded));
  checked.toStrictEqual(expected);

  const invalid = [
    { ...expected, name: ' ' }, { ...expected, name: 'a\0b' },
    { ...expected, name: fullName + 'b' }, { ...expected, expectedSequence: 1 },
    { ...expected, action: groupExample.Create },
  ];
  for (const body of invalid)
    assert.equal(createGroupCommandSchema.safeParse(body).success, false);
}

function checksChanges()
{
  const addition = { action: groupExample.Add, commandId: 'new-command', memberId: 'alex' };
  const removal = { ...addition, action: groupExample.Remove };
  assert.equal(addMemberCommandSchema.safeParse(addition).success, true);
  assert.equal(addMemberCommandSchema.safeParse(removal).success, false);
  assert.equal(removeMemberCommandSchema.safeParse(removal).success, true);
  assert.equal(removeMemberCommandSchema.safeParse(addition).success, false);
  const wrongAddition = { ...addition, groupId: 'sales' };
  const wrongRemoval = { ...removal, groupId: 'sales' };
  assert.equal(addMemberCommandSchema.safeParse(wrongAddition).success, false);
  assert.equal(removeMemberCommandSchema.safeParse(wrongRemoval).success, false);
}

function checksUpdates()
{
  const receipt = { status: groupExample.Appended, groupId: 'sales', changeId: 'change', sequence: 4 };
  const updates = [
    { content: 'current', iam: 'applying' },
    { content: 'applying', iam: 'current' },
    { content: 'current', iam: 'current' },
  ];
  for (const projection of updates) {
    const change = { ...receipt, projection };
    const checked = expect(groupChangeSchema.parse(change));
    checked.toStrictEqual(change);
  }
  const incomplete = { ...receipt, projection: { content: 'current' } };
  assert.equal(groupChangeSchema.safeParse(incomplete).success, false);
}

it('reads the same group from a list and ignores extra reply fields', readsGroup);
it('rejects private access and unrecognised membership sources', protectsPrivateRecords);
it('checks the trimmed name and accepts only the creation fields', checksName);
it('rejects the wrong membership action and group identifiers in the body', checksChanges);
it('keeps directory progress separate from permission updates', checksUpdates);
