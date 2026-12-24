import { assert, it } from 'vitest';

import { memberStateSchema, realtimeMessageSchema, subscribeSchema } from '../src/realtime.ts';

/** Pin version one independently of the implementation. */
const wire = {
  Member: 'member',
  Subscribe: 'subscribe',
  Resync: 'resync',
  Joined: 'joined',
  Ready: 'ready',
  Unsupported: 'offline',
  Administrator: 'administrator',
} as const;

const member = {
  memberId: 'alice',
  email: 'alice@example.test',
  displayName: null,
  role: wire.Member,
  status: wire.Joined,
};
const envelope = { version: 1, topic: 'members', position: 8, generation: 2 } as const;

function requireGenerationOnReplies()
{
  const initial = { type: wire.Subscribe, topic: 'members', since: 0 } as const;
  const resume = { ...initial, since: 8, generation: 2 };
  assert.deepEqual(subscribeSchema.parse(initial), initial);
  assert.deepEqual(subscribeSchema.parse(resume), resume);
  const resync = { ...envelope, type: wire.Resync };
  assert.deepEqual(realtimeMessageSchema.parse(resync), resync);
  const missing = { version: 1, topic: 'members', type: wire.Ready, position: 8 };
  assert.isFalse(realtimeMessageSchema.safeParse(missing).success);
  for (const generation of [-1, 0.5, Number.MAX_SAFE_INTEGER + 1, '2', null])
  {
    const outgoing = { ...initial, generation };
    const incoming = { ...resync, generation };
    assert.isFalse(subscribeSchema.safeParse(outgoing).success);
    assert.isFalse(realtimeMessageSchema.safeParse(incoming).success);
  }
}

function checkMemberChanges()
{
  const frame = { ...envelope, type: wire.Member, member };
  assert.deepEqual(realtimeMessageSchema.parse(frame), frame);
  const invalid = [
    { ...member, credential: 'private' },
    { ...member, role: wire.Unsupported },
    { ...member, status: wire.Unsupported },
    { ...member, displayName: 1 },
  ];
  for (const change of invalid)
  {
    assert.isFalse(memberStateSchema.safeParse(change).success);
    const reply = { ...frame, member: change };
    assert.isFalse(realtimeMessageSchema.safeParse(reply).success);
  }
  const unexpectedMember = { ...frame, type: wire.Ready };
  assert.isFalse(realtimeMessageSchema.safeParse(unexpectedMember).success);
}

it('accepts a first subscription but requires generation on every reply', requireGenerationOnReplies);
it('rejects private member fields and data on a ready notice', checkMemberChanges);

function checkedRoles()
{
  const roles = memberStateSchema.shape.role;
  const expected = { owner: 'owner', admin: 'admin', member: 'member' } as const;
  assert.deepEqual(roles.enum, expected);
  for (const role of Object.values(expected))
  {
    const change = { ...member, role };
    const parsed = memberStateSchema.parse(change);
    assert.strictEqual(parsed.role, role);
  }
  const unsupported = { ...member, role: wire.Administrator };
  const result = memberStateSchema.safeParse(unsupported);
  assert.isFalse(result.success);
}

it('keeps the three case-sensitive roles and their public names', checkedRoles);
