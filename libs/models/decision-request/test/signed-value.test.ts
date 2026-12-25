import { assert, it } from 'vitest';

import { signedValue } from '@opencrane/models-decision-request/signed-value';

/** A verifier must see every field exactly as received, including ones a route would drop. */
function keepsContainerReferences()
{
  const command = { unexpected: true, total: 42, payer: { active: false } };
  const list = [command, false];
  const expectedKeys = ['unexpected', 'total', 'payer'];

  const received = signedValue.parse(command);
  const keys = Object.keys(command);
  const receivedList = signedValue.parse(list);
  assert.strictEqual(received, command);
  assert.deepStrictEqual(keys, expectedKeys);
  assert.strictEqual(receivedList, list);
}

it('keeps signed objects and arrays intact until signature verification', keepsContainerReferences);

/** Leave every possible JSON scalar for the caller's signature and command checks. */
function keepsScalarValues()
{
  const overflow = Number.POSITIVE_INFINITY;
  const examples = ['payer', false, true, null, 123, -0, overflow, -overflow];
  for (const example of examples)
  {
    const parsed = signedValue.parse(example);
    assert.strictEqual(parsed, example);
  }
}

it('retains parsed scalars including numeric overflow', keepsScalarValues);

/** Refuse invalid scalar inputs that could be silently changed by JSON serialisation. */
function rejectsInvalidScalars()
{
  const invalid = [undefined, 2n, Number.NaN];
  for (const value of invalid)
  {
    const result = signedValue.safeParse(value);
    assert.isFalse(result.success);
  }
}

it('rejects values that JSON cannot produce', rejectsInvalidScalars);
