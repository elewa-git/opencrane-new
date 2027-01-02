/** @file Check the unit and the fixed nightly allowance recorded by Memory maintenance. */
import { assert, it } from 'vitest';
import { z } from 'zod';
import { getEventDefinition } from '@opencrane/events/event-lookup';
import { memoryMaintenanceRecordedDataSchema } from '@opencrane/events-memory-records';

function integerCap()
{
  const options = { io: 'input' } as const;
  const schema = z.toJSONSchema(memoryMaintenanceRecordedDataSchema, options);
  const acceptedCap = schema.properties?.['acceptedCapCents'];
  if (typeof acceptedCap !== 'object')
    throw new Error('Missing nightly allowance schema');
  assert.strictEqual(acceptedCap.type, 'integer');
  assert.strictEqual(acceptedCap.minimum, 0);
}
it('declares the nightly cap as whole, non-negative euro cents', integerCap);

function exactCap()
{
  const definition = getEventDefinition('memory.maintenance_recorded');
  assert.isDefined(definition);
  const example = definition.example;
  const accepted = memoryMaintenanceRecordedDataSchema.safeParse(example);
  assert.isTrue(accepted.success);
  const invalidAmounts = [99, 101, 0, -1, 1.5, 2 ** 53, Number.NaN,
    Number.POSITIVE_INFINITY, '100'];
  for (const acceptedCapCents of invalidAmounts) {
    const invalid = { ...example, acceptedCapCents };
    const parsed = memoryMaintenanceRecordedDataSchema.safeParse(invalid);
    assert.isFalse(parsed.success);
  }
}
it('accepts only the fixed 100-cent nightly cap', exactCap);
