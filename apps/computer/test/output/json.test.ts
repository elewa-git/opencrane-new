/** @file Check which message values the Computer can pass to a field reader. */

import assert from 'node:assert/strict';
import { it } from 'vitest';
import { jsonObject, parseJson } from '../../src/json/message.ts';

function preservesOmittedFields()
{
  const wire = '{"flag":false,"note":null,"__proto__":"text","items":[0]}';
  const message = parseJson(wire);
  const object = jsonObject(message);
  assert.equal(object, message);
  assert.equal(Object.hasOwn(object, 'missing'), false);
  assert.equal(object['note'], null);
  assert.equal(object['flag'], false);
  assert.equal(object['__proto__'], 'text');
  assert.deepEqual(object['items'], [0]);
}

function rejectsMalformedObjects()
{
  const incomplete = { reply: { text: undefined } };
  const invalid = [[], true, null, 'text', undefined, incomplete, { count: 2n }];
  for (const value of invalid)
  {
    const read = jsonObject.bind(null, value);
    assert.throws(read, /^Error: Expected object$/u);
  }
  const brokenText = parseJson.bind(null, '{"message":');
  assert.throws(brokenText, SyntaxError);
}

function handlesDeepValues()
{
  const depth = 20_000;
  const encoded = '{"items":' + '['.repeat(depth) + 'true' + ']'.repeat(depth) + '}';
  const decoded = parseJson(encoded);
  const object = jsonObject(decoded);
  assert.ok(Array.isArray(object['items']));
}

it('keeps null, false and original keys without filling omitted fields', preservesOmittedFields);
it('refuses malformed JSON, scalars, arrays and internal values as objects', rejectsMalformedObjects);
it('checks deeply nested replies without growing the call stack', handlesDeepValues);
