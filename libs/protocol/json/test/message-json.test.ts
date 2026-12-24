import { assert, it } from 'vitest';

import { messageJsonSchema } from '@opencrane/protocol-json';

/** Keep a repeated object and a key with special meaning to JavaScript intact. */
function preservesFields()
{
  const details = { values: [false, null, 1, 'message'] };
  const input = { ['__proto__']: details, second: details };
  const result = messageJsonSchema.safeParse(input);
  assert.isTrue(result.success);
  assert.strictEqual(result.data, input);
}

it('keeps the original object and its own keys', preservesFields);

/** Leave an overflowing exponent to the validator for its particular field. */
function checksNumbers()
{
  const overflow = messageJsonSchema.safeParse(Number.POSITIVE_INFINITY);
  const invalid = messageJsonSchema.safeParse(Number.NaN);
  assert.isTrue(overflow.success);
  assert.isFalse(invalid.success);
}

it('reserves overflow handling for the receiving contract', checksNumbers);

/** Refuse circular references, holes and non-JSON values even inside an extra field. */
function rejectsInvalidFields()
{
  const cycle: object[] = [];
  cycle.push(cycle);
  const sparse = new Array<number>(3);
  sparse[0] = 1;
  sparse[2] = 3;
  const invalid = [cycle, sparse, new Date(0), { ['__proto__']: 1n }];
  for (const input of invalid)
  {
    const result = messageJsonSchema.safeParse(input);
    assert.isFalse(result.success);
  }
}

it('rejects cycles, sparse arrays and non-JSON fields', rejectsInvalidFields);
