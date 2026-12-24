import { expect, expectTypeOf, it } from 'vitest';
import { memberRemovalCommandSchema } from '../src/member-removal.ts';
import type { MemberRemovalCommand } from '../src/member-removal.types.ts';

const command = {
  commandId: 'remove-alex', expectedSequence: 0, reviewRevision: 'a1'.repeat(32),
};

function removalRequest()
{
  expectTypeOf<MemberRemovalCommand>().toEqualTypeOf<typeof command>();
  expectTypeOf<typeof memberRemovalCommandSchema.parse>().returns.toEqualTypeOf<MemberRemovalCommand>();
  expect(memberRemovalCommandSchema.parse(command)).toEqual(command);
}
it('accepts the three fields from the reviewed removal', removalRequest);

function invalidRevision(reviewRevision: string)
{
  const proposed = { ...command, reviewRevision };
  expect(memberRemovalCommandSchema.safeParse(proposed).success).toBe(false);
}
it.each(['a'.repeat(63), 'a'.repeat(65), 'A'.repeat(64), 'x'.repeat(64)])(
  'rejects an invalid review revision %s', invalidRevision);

function invalidSequence(expectedSequence: number)
{
  const proposed = { ...command, expectedSequence };
  expect(memberRemovalCommandSchema.safeParse(proposed).success).toBe(false);
}
it.each([-1, 1.25, Number.MAX_SAFE_INTEGER + 1])(
  'rejects an invalid membership position %s', invalidSequence);

function invalidFields()
{
  const badId = { ...command, commandId: 'wrong id' };
  const missingRevision = { commandId: command.commandId, expectedSequence: 0 };
  const extraField = { ...command, memberId: 'different-member' };
  expect(memberRemovalCommandSchema.safeParse(badId).success).toBe(false);
  expect(memberRemovalCommandSchema.safeParse(missingRevision).success).toBe(false);
  expect(memberRemovalCommandSchema.safeParse(extraField).success).toBe(false);
}
it('rejects an invalid id, missing revision or extra target', invalidFields);
