import { assert, it } from 'vitest';

import { computerRowSchema, computersResponseSchema } from '../src/computers.ts';

/** Pin the public spellings independently of the status check. */
const wire = {
  Personal: 'personal',
  Team: 'team',
  Claiming: 'claiming',
  Retired: 'retired',
  Unsupported: 'recovering',
  Group: 'group',
} as const;

const changedAt = '2026-10-01T00:27:00Z';
const loadedAt = '2026-10-01T01:27:03+01:00';
const pending = {
  assistantId: 'personal-alice',
  ownerId: 'alice',
  kind: wire.Personal,
  computerId: null,
  generation: 0,
  status: wire.Claiming,
  changedAt,
};

function readInventory()
{
  const assigned = {
    ...pending, ownerId: 'support', assistantId: 'shared-support', kind: wire.Team,
    computerId: 'desktop', generation: 1, status: wire.Retired,
  };
  const inventory = { rows: [pending, assigned], loadedAt };
  assert.deepEqual(computersResponseSchema.parse(inventory), inventory);
  const empty = { rows: [], loadedAt };
  assert.deepEqual(computersResponseSchema.parse(empty), empty);
}

function recogniseStatuses()
{
  const accepted = ['claiming', 'starting', 'ready', 'suspended', 'lost', 'retired'];
  for (const status of accepted)
    assert.isTrue(computerRowSchema.safeParse({ ...pending, status }).success);
  const chatOnly = { ...pending, status: wire.Unsupported };
  assert.isFalse(computerRowSchema.safeParse(chatOnly).success);
}

function rejectPrivateOrInvalidRows()
{
  const invalid = [
    { assistantId: '' }, { ownerId: '' }, { computerId: '' },
    { kind: wire.Group }, { generation: -1 }, { generation: 0.5 },
    { generation: Number.MAX_SAFE_INTEGER + 1 }, { changedAt: 'yesterday' },
    { sandboxUid: 'private' }, { tokenId: 'private' }, { chatState: wire.Unsupported },
  ];
  for (const fields of invalid)
  {
    const reply = { rows: [{ ...pending, ...fields }], loadedAt };
    assert.isFalse(computersResponseSchema.safeParse(reply).success);
  }
  const extra = { rows: [], loadedAt, token: 'private' };
  assert.isFalse(computersResponseSchema.safeParse(extra).success);
  assert.isFalse(computersResponseSchema.safeParse({ rows: [] }).success);
}

it('allows an empty list, a waiting personal assistant and a team computer', readInventory);
it('distinguishes the six computer statuses from chat recovery', recogniseStatuses);
it('rejects invalid fields and private runtime details', rejectPrivateOrInvalidRows);
