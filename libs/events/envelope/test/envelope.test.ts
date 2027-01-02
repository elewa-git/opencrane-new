/** @file Check event metadata, shared payload fields and reads with a selected schema. */
import { assert, describe, expectTypeOf, it, test } from 'vitest';
import { z } from 'zod';

import type { EventDefinition, EventPayload } from '@opencrane/events-definitions/types';

import type { EventEnvelope } from '../src/envelope.types.ts';
import { data, readEventFields } from '../src/fields.ts';
import {
  correlationIdsSchema, eventEnvelopeSchema, isModelsWorker, principalSchema,
} from '../src/envelope.ts';

const greeting = z.strictObject({ hello: z.string() });
const greetingEnvelope = eventEnvelopeSchema(greeting);
const human = 'human';
const system = 'system';

function checkEventEnvelope()
{
  const memberJoined = 'member.joined';
  const validEnvelope = {
    id: 'evt_1',
    type: memberJoined,
    source: 'opencrane-server',
    time: '2026-09-30T10:00:00.000Z',
    subject: 'member-alice',
    silo: 'acme',
    principal: { id: 'alice', kind: human },
    correlation: { conversation: 'conv_1' },
    data: { hello: 'world' },
  };

  function acceptsEnvelope()
  {
    const result = greetingEnvelope.safeParse(validEnvelope);
    assert.isTrue(result.success);
  }
  it('accepts a fully-formed envelope', acceptsEnvelope);

  function defaultsCorrelation()
  {
    const { correlation: _correlation, ...withoutCorrelation } = validEnvelope;
    const result = greetingEnvelope.parse(withoutCorrelation);
    assert.deepEqual(result.correlation, {});
  }
  it('defaults correlation ids to an empty object when omitted', defaultsCorrelation);

  function allowsTimer()
  {
    const { principal: _principal, ...withoutPrincipal } = validEnvelope;
    const result = greetingEnvelope.safeParse(withoutPrincipal);
    assert.isTrue(result.success);
  }
  it('allows an event with no principal (e.g. a timer firing)', allowsTimer);

  function requiresSilo()
  {
    const { silo: _silo, ...withoutSilo } = validEnvelope;
    const result = greetingEnvelope.safeParse(withoutSilo);
    assert.isFalse(result.success);
  }
  it('rejects a missing required field', requiresSilo);

  function requiresTimestamp()
  {
    const invalid = { ...validEnvelope, time: 'not-a-date' };
    const result = greetingEnvelope.safeParse(invalid);
    assert.isFalse(result.success);
  }
  it('rejects an invalid timestamp', requiresTimestamp);

  function refusesExtraField()
  {
    const invalid = { ...validEnvelope, extra: 'nope' };
    const result = greetingEnvelope.safeParse(invalid);
    assert.isFalse(result.success);
  }
  it('rejects an unknown top-level field (the envelope is strict)', refusesExtraField);

  function checksPayload()
  {
    const payload = z.strictObject({ count: z.number() });
    const typed = eventEnvelopeSchema(payload);
    const valid = { ...validEnvelope, data: { count: 1 } };
    assert.isTrue(typed.safeParse(valid).success);
    const invalid = { ...validEnvelope, data: { count: 'one' } };
    assert.isFalse(typed.safeParse(invalid).success);
  }
  it('checks data against the schema it was built with', checksPayload);

  function checksReceiptWindow()
  {
    const digest = 'b'.repeat(64);
    function receipt(_entry: undefined, index: number)
    {
      return { sequence: index + 1, digest };
    }

    const precedingWindow = { length: 63 };
    const preceding = Array.from(precedingWindow, receipt);
    const report = { sequence: 64, digest, computerId: 'laptop', preceding };
    const input = { ...validEnvelope, report };
    const accepted = greetingEnvelope.safeParse(input);
    assert.isTrue(accepted.success);

    const repeated = { ...report, sequence: 63 };
    const duplicate = { ...validEnvelope, report: repeated };
    const invalid = greetingEnvelope.safeParse(duplicate);
    assert.isFalse(invalid.success);
  }
  it('accepts 63 earlier receipts only when they precede this report', checksReceiptWindow);
}

describe('eventEnvelopeSchema', checkEventEnvelope);


function checksCorrelationReferences()
{
  const longest = 'a'.repeat(300);
  const tooLong = longest + 'z';
  for (const request of ['task:agent.run_1-2', longest])
  {
    const fields = { request };
    const accepted = correlationIdsSchema.parse(fields);
    assert.deepEqual(accepted, fields);
  }
  for (const request of ['', 'task/1', 'two words', tooLong])
  {
    const fields = { request };
    const rejected = correlationIdsSchema.safeParse(fields);
    assert.isFalse(rejected.success);
  }
}
it('keeps the request reference alphabet and 300-character limit', checksCorrelationReferences);

function checksPrincipalChoices()
{
  const expected = ['human', 'agent', 'system'];
  const choices = principalSchema.shape.kind.enum;
  const keys = Object.keys(choices);
  const values = Object.values(choices);
  assert.deepEqual(keys, expected);
  assert.deepEqual(values, expected);
}
it('keeps the lower-case key used by existing event writers', checksPrincipalChoices);

function checksModelsWorker()
{
  const source = 'models';
  const worker = { id: source, kind: system } as const;
  const otherWorker = { id: 'opencrane-ops', kind: system } as const;
  const member = { id: source, kind: human } as const;
  const records = [
    { source, principal: worker, expected: true },
    { source: 'opencrane-server', principal: worker, expected: false },
    { source, principal: otherWorker, expected: false },
    { source, principal: member, expected: false },
    { source, principal: undefined, expected: false },
  ];
  for (const record of records)
  {
    const recognised = isModelsWorker(record);
    assert.strictEqual(recognised, record.expected);
  }
}
it('requires the Models source, system role and worker identity together', checksModelsWorker);

// A reader without a selected event type may still rely on named fields.
type RegisteredPayload = z.output<EventDefinition['dataSchema']>;
const registeredPayload = expectTypeOf<RegisteredPayload>();
registeredPayload.toEqualTypeOf<EventPayload>();
const storedPayload = expectTypeOf<EventEnvelope['data']>();
storedPayload.toEqualTypeOf<EventPayload>();

// Once the reader selects a schema, keep its more precise field types.
type PositionSchema = z.ZodObject<{ sequence: z.ZodNumber }>;
type Position = EventEnvelope<PositionSchema>['data'];
const selectedPosition = expectTypeOf<Position>();
selectedPosition.toEqualTypeOf<{ sequence: number }>();

/** Leave field validation to the schema for the recorded event type. */
function readsObjectFields()
{
  const payload = { amountCents: 300, details: { reported: true }, values: [1, 2] };
  const record = { data: payload };
  const fields = data(record);
  const amount = expectTypeOf(fields.amountCents);
  amount.toEqualTypeOf<number | undefined>();
  const details = expectTypeOf(fields.details);
  details.toEqualTypeOf<typeof payload.details | undefined>();
  assert.deepEqual(fields, payload);
}

test('reads existing object fields without requiring a domain-specific shape', readsObjectFields);

const invalidPayloads = [
  { example: 'null', input: null },
  { example: 'missing', input: undefined },
  { example: 'number', input: 1 },
  { example: 'string', input: 'text' },
  { example: 'boolean', input: false },
  { example: 'list', input: [] },
] as const;

/** Reject an invalid container before a caller can use it as an event record. */
function rejectsNonRecord(example: (typeof invalidPayloads)[number])
{
  /** Exercise the record check before the caller gets to inspect the fields. */
  function read()
  {
    const event = { data: example.input };
    return data(event);
  }
  assert.throws(read, z.ZodError);
}

test.each(invalidPayloads)('refuses a $example payload', rejectsNonRecord);

/** Share the schema across events without retaining a previous event's fields. */
function readsEachPayload()
{
  const nested = { revision: 1 };
  const payload = { nested, active: true, absent: undefined };
  const event = { data: payload };
  const first = data(event);
  assert.notStrictEqual(first, payload);
  assert.strictEqual(first.nested, nested);
  assert.property(first, 'absent');
  payload.active = false;
  const second = data(event);
  assert.isFalse(second.active);
  const empty = { data: {} };
  assert.deepEqual(data(empty), {});
}

/** Check the keys without interpreting the values as a particular kind of event. */
function checksKeysOnly()
{
  const marker = Symbol('uninterpreted value');
  const payload = { value: marker };
  const record = { data: payload };
  const fields = data(record);
  assert.strictEqual(fields.value, marker);
  const withSymbolKey = { [marker]: 'text' };
  /** Reject keys which cannot be recorded in JSON. */
  function read()
  {
    const event = { data: withSymbolKey };
    return data(event);
  }
  assert.throws(read, z.ZodError);
}

test('returns a fresh shallow record on each read', readsEachPayload);
test('requires string keys and leaves their values untouched', checksKeysOnly);

/** Keep a writable copy separate from the event, even when the input is frozen. */
function isolatesCopiedFields()
{
  const payload = { count: 1, privateNote: 'do not copy' };
  const hidden = { enumerable: false };
  Object.defineProperty(payload, 'privateNote', hidden);
  Object.defineProperty(payload, Symbol('hidden'), hidden);
  const reservedKey = '__proto__';
  const prototype = { enumerable: true, value: { count: 2 } };
  Object.defineProperty(payload, reservedKey, prototype);
  const frozen = Object.freeze(payload);
  const record = { data: frozen };
  const fields = data(record);
  assert.deepEqual(fields, { count: 1 });
  fields.count = 3;
  assert.strictEqual(record.data.count, 1);
  const keys = Reflect.ownKeys(fields);
  assert.deepEqual(keys, ['count']);
}

test('copies only the saved fields and leaves a frozen event intact', isolatesCopiedFields);

const integer = z.int();
const sequenceAsText = integer.transform(String);
const boolean = z.boolean();
const optionalActive = boolean.optional();
const selected = z.object({
  turnId: z.string(),
  sequence: sequenceAsText,
  active: optionalActive,
});

/** Infer the reader's result from the requested schema, including its conversions. */
function readsSelectedFields()
{
  const payload = { turnId: 'turn', sequence: 7, active: true, extra: 'unselected' };
  const result = readEventFields({ data: payload }, selected);
  const parsed = expectTypeOf(result);
  parsed.toEqualTypeOf<z.ZodSafeParseResult<z.output<typeof selected>>>();
  assert.isTrue(result.success);
  if (result.success)
  {
    const turnId = expectTypeOf(result.data.turnId);
    turnId.toEqualTypeOf<string>();
    const sequence = expectTypeOf(result.data.sequence);
    sequence.toEqualTypeOf<string>();
    const active = expectTypeOf(result.data.active);
    active.toEqualTypeOf<boolean | undefined>();
    assert.deepEqual(result.data, { turnId: 'turn', sequence: '7', active: true });
  }
}

/** Keep the typed failure separate from a record with unchecked fields. */
function refusesInvalidFields()
{
  const payload = { turnId: 'turn', sequence: '7' };
  const result = readEventFields({ data: payload }, selected);
  const parsed = expectTypeOf(result);
  parsed.toEqualTypeOf<z.ZodSafeParseResult<z.output<typeof selected>>>();
  assert.isFalse(result.success);
  if (!result.success)
  {
    const failure = expectTypeOf(result.error);
    failure.toEqualTypeOf<z.ZodError<z.output<typeof selected>>>();
    assert.deepEqual(result.error.issues[0]?.path, ['sequence']);
    assert.notProperty(result, 'data');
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

  assert.throws(read, z.ZodError);
}

test('returns exactly the checked fields with their output types', readsSelectedFields);
test('reports the affected field without returning unchecked data', refusesInvalidFields);
test('preserves the outer record error when reading selected fields', rejectsInvalidContainer);
