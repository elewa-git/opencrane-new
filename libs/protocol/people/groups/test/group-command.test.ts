import { assert, expect, it } from 'vitest';

import { groupCommandSchema, groupRequestSchema } from '../src/group-command.ts';

// Keep the submitted actions independent of the group command validator.
const submitted = {
  Create: 'create',
  Add: 'add',
  Remove: 'remove',
  Admin: 'admin',
} as const;

const creation = { commandId: 'create-1', groupId: 'sales', name: '  Sales  ' };
const membership = { action: submitted.Add, commandId: 'change-1', memberId: 'alex' };

function createsGroup()
{
  const check = groupRequestSchema();
  const request = check.parse(creation);
  const checked = expect(groupCommandSchema.parse(request));
  const saved = { action: submitted.Create, commandId: 'create-1', groupId: 'sales', name: 'Sales' };
  checked.toStrictEqual(saved);

  const replaced = { ...creation, action: submitted.Create };
  assert.equal(check.safeParse(replaced).success, false);
  assert.equal(groupCommandSchema.safeParse(creation).success, false);
}

function usesPath()
{
  const check = groupRequestSchema('sales');
  for (const action of [submitted.Add, submitted.Remove]) {
    const body = { ...membership, action };
    const request = check.parse(body);
    const checked = expect(groupCommandSchema.parse(request));
    checked.toStrictEqual({ ...body, groupId: 'sales' });
    assert.equal(groupCommandSchema.safeParse(body).success, false);
  }
}

function rejectsDifferentTarget()
{
  const requests = [
    { groupId: 'sales', body: { ...membership, groupId: 'sales' } },
    { groupId: 'sales', body: { ...membership, groupId: 'finance' } },
    { groupId: 'sales', body: { ...membership, action: submitted.Create } },
    { groupId: 'sales', body: { ...membership, role: submitted.Admin } },
    { groupId: undefined, body: membership },
    { groupId: 'sales', body: creation },
    { groupId: 'sales', body: null },
  ];
  for (const request of requests) {
    const check = groupRequestSchema(request.groupId);
    assert.equal(check.safeParse(request.body).success, false);
  }

  function invalidPath()
  {
    groupRequestSchema('not a group id');
  }
  assert.throws(invalidPath);
}

it('adds the creation action only after checking the body', createsGroup);
it('uses the group from the path for additions and removals', usesPath);
it('rejects a second group identifier, extra fields and command substitutions', rejectsDifferentTarget);
