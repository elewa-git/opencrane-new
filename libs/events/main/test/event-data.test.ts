import { expect, expectTypeOf, test } from 'vitest';
import { z } from 'zod';
import { data, readEventFields } from '../src/envelope.ts';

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

const selected = z.object({
  turnId: z.string(),
  sequence: z.int().transform(String),
  active: z.boolean().optional(),
});

/** Infer the reader's result from the requested schema, including its conversions. */
function readsSelectedFields()
{
  const payload = { turnId: 'turn', sequence: 7, active: true, extra: 'unselected' };
  const result = readEventFields({ data: payload }, selected);
  expectTypeOf(result).toEqualTypeOf<z.ZodSafeParseResult<z.output<typeof selected>>>();
  expect(result.success).toBe(true);
  if (result.success)
  {
    expectTypeOf(result.data.turnId).toEqualTypeOf<string>();
    expectTypeOf(result.data.sequence).toEqualTypeOf<string>();
    expectTypeOf(result.data.active).toEqualTypeOf<boolean | undefined>();
    expect(result.data).toEqual({ turnId: 'turn', sequence: '7', active: true });
  }
}

/** Keep the typed failure separate from a record with unchecked fields. */
function refusesInvalidFields()
{
  const payload = { turnId: 'turn', sequence: '7' };
  const result = readEventFields({ data: payload }, selected);
  expectTypeOf(result).toEqualTypeOf<z.ZodSafeParseResult<z.output<typeof selected>>>();
  expect(result.success).toBe(false);
  if (!result.success)
  {
    expectTypeOf(result.error).toEqualTypeOf<z.ZodError<z.output<typeof selected>>>();
    expect(result.error.issues[0]?.path).toEqual(['sequence']);
    expect(result).not.toHaveProperty('data');
  }
}

/** Reject malformed containers before interpreting the requested fields. */
function rejectsInvalidContainer()
{
  const malformed = { data: null };

  /** Exercise the public call so a field error cannot mask a bad record. */
  function read()
  {
    return readEventFields(malformed, selected);
  }

  expect(read).toThrow(z.ZodError);
}

test('returns exactly the checked fields with their output types', readsSelectedFields);
test('reports the affected field without returning unchecked data', refusesInvalidFields);
test('preserves the outer record error when reading selected fields', rejectsInvalidContainer);
