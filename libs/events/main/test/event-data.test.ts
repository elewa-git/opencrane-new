import { expect, test } from 'vitest';
import { z } from 'zod';
import { data } from '../src/index.ts';

/** Leave field validation to the schema for the recorded event type. */
function readsObjectFields()
{
  const payload = { amountCents: 300, details: { reported: true }, values: [1, 2] };
  expect(data({ data: payload })).toEqual(payload);
}

test('reads existing object fields without requiring a domain-specific shape', readsObjectFields);

const invalidPayloads = [
  { kind: 'null', input: null },
  { kind: 'missing', input: undefined },
  { kind: 'number', input: 1 },
  { kind: 'string', input: 'text' },
  { kind: 'boolean', input: false },
  { kind: 'list', input: [] },
] as const;

/** Reject an invalid container before a caller can use it as an event record. */
function rejectsNonRecord(example: (typeof invalidPayloads)[number])
{
  const read = data.bind(undefined, { data: example.input });
  expect(read).toThrow(z.ZodError);
}

test.each(invalidPayloads)('refuses a $kind payload', rejectsNonRecord);

/** Share the schema across events without retaining a previous event's fields. */
function readsEachPayload()
{
  const nested = { revision: 1 };
  const payload = { nested, active: true, absent: undefined };
  const event = { data: payload };
  expect(data(event)).not.toBe(payload);
  expect(data(event)['nested']).toBe(nested);
  expect(data(event)).toHaveProperty('absent');
  payload.active = false;
  expect(data(event)['active']).toBe(false);
  expect(data({ data: {} })).toEqual({});
}

/** Check the keys without interpreting the values as a particular kind of event. */
function checksKeysOnly()
{
  const marker = Symbol('uninterpreted value');
  const payload = { value: marker };
  expect(data({ data: payload })['value']).toBe(marker);
  const withSymbolKey = { [marker]: 'text' };
  const read = data.bind(undefined, { data: withSymbolKey });
  expect(read).toThrow(z.ZodError);
}

test('returns a fresh shallow record on each read', readsEachPayload);
test('requires string keys and leaves their values untouched', checksKeysOnly);
