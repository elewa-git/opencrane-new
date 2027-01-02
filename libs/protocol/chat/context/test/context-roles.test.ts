/** @file Check member roles in the context returned when chat opens. */
import { assert, it } from 'vitest';
import { chatContextSchema } from '../src/context.ts';

function contextRoles()
{
  const context = { memberId: 'alice', assistantId: null };
  const legacy = chatContextSchema.parse(context);
  assert.isUndefined(legacy.role);
  const expected = ['owner', 'admin', 'member'] as const;
  for (const role of expected)
  {
    const reply = { ...context, role };
    const parsed = chatContextSchema.parse(reply);
    assert.strictEqual(parsed.role, role);
  }
  const administrator = 'administrator';
  const unsupported = { ...context, role: administrator };
  const result = chatContextSchema.safeParse(unsupported);
  assert.isFalse(result.success);
}

it('accepts the three member roles and older chat contexts without a role', contextRoles);
