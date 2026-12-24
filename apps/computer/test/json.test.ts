/** @file Check which message values the Computer can pass to a field reader. */

import { expect, it } from 'vitest';
import { jsonObject, parseJson } from '../src/json/message.ts';

function preservesOmittedFields()
{
  const wire = '{"flag":false,"note":null,"__proto__":"text","items":[0]}';
  const message = parseJson(wire);
  const object = jsonObject(message);
  expect(object).toBe(message);
  expect(Object.hasOwn(object, 'missing')).toBe(false);
  expect(object['note']).toBeNull();
  expect(object['flag']).toBe(false);
  expect(object['__proto__']).toBe('text');
  expect(object['items']).toEqual([0]);
}

function rejectsMalformedObjects()
{
  const incomplete = { reply: { text: undefined } };
  const invalid = [[], true, null, 'text', undefined, incomplete, { count: 2n }];
  for (const value of invalid)
  {
    const read = jsonObject.bind(null, value);
    expect(read).toThrow('Expected object');
  }
  const brokenText = parseJson.bind(null, '{"message":');
  expect(brokenText).toThrow(SyntaxError);
}

function handlesDeepValues()
{
  const depth = 20_000;
  const encoded = '{"items":' + '['.repeat(depth) + 'true' + ']'.repeat(depth) + '}';
  const decoded = parseJson(encoded);
  const object = jsonObject(decoded);
  expect(Array.isArray(object['items'])).toBe(true);
}

it('keeps null, false and original keys without filling omitted fields', preservesOmittedFields);
it('refuses malformed JSON, scalars, arrays and internal values as objects', rejectsMalformedObjects);
it('checks deeply nested replies without growing the call stack', handlesDeepValues);
