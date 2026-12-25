import { assert, it } from 'vitest';

import { messageJsonSchema, messageObjectSchema } from '@opencrane/protocol-json';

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

/** Require a field map for a message while preserving the order and contents of its keys. */
function checksNamedFields()
{
  const original = { id: 1, ['__proto__']: 'preserved', nested: { ok: true } };
  const message = messageObjectSchema.parse(original);
  assert.strictEqual(message, original);
  assert.strictEqual(message['__proto__'], 'preserved');
  const malformed = [null, false, 10, 'text', [], { nested: { id: undefined } }];
  for (const value of malformed) {
    const invalid = messageObjectSchema.safeParse(value);
    assert.isFalse(invalid.success);
  }
}

it('requires named JSON fields before reading a message', checksNamedFields);
