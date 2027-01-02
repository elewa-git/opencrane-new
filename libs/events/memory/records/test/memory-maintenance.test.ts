/** @file Pin the allowance accepted by the Memory maintenance validator. */

import { assert, it } from 'vitest';
import { z } from 'zod';

import { memoryMaintenanceBoundDataSchema } from '@opencrane/events-memory-records';

const personalMemory = 'person';
const integerField = 'integer';
const binding = {
  scopeId: 'a'.repeat(64),
  scopeKind: personalMemory,
  ownerId: 'alice',
  memberId: 'alice',
  assistantId: 'alice-assistant',
  payingGroupId: 'sales',
  enabled: true,
  acceptedCapCents: 100,
  revision: 1,
};

function exportsIntegerCents()
{
  const options = { io: 'input' } as const;
  const schema = z.toJSONSchema(memoryMaintenanceBoundDataSchema, options);
  const cap = schema.properties?.['acceptedCapCents'];
  if (typeof cap !== 'object')
    throw new Error('Missing allowance schema');
  assert.strictEqual(cap.type, integerField);
  assert.strictEqual(cap.minimum, 0);
}
it('exports the accepted nightly cap as non-negative integer cents', exportsIntegerCents);

function acceptsExactlyOneHundredCents()
{
  const parsed = memoryMaintenanceBoundDataSchema.parse(binding);
  assert.strictEqual(parsed.acceptedCapCents, 100);
}
it('accepts an explicit nightly cap of exactly 100 cents', acceptsExactlyOneHundredCents);

function refusesOtherCaps(acceptedCapCents: typeof refusedCaps[number])
{
  const input = { ...binding, acceptedCapCents };
  const result = memoryMaintenanceBoundDataSchema.safeParse(input);
  assert.isFalse(result.success);
}
const refusedCaps = [
  undefined, 0, 99, 101, 100.5, -1, Number.MAX_SAFE_INTEGER,
  Number.MAX_SAFE_INTEGER + 1, Number.NaN, Number.POSITIVE_INFINITY, '100',
];
it.each(refusedCaps)('refuses the nightly cap %s', refusesOtherCaps);
