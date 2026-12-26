/** @file Check the data a reader may use before and after selecting an event schema. */
import { assert, expectTypeOf, test } from 'vitest';
import { z } from 'zod';
import type { EventDefinition, EventPayload } from '@opencrane/events-definitions/types';
import type { EventEnvelope } from '@opencrane/events-envelope/types';
import { data, readEventFields } from '@opencrane/events-envelope/fields';
import {
  conversationEventId,
  validPreferenceIdentity,
} from '@opencrane/events-conversations/identity';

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

const participantAdded = 'participant.added';
const participantRemoved = 'participant.removed';
const conversationClosed = 'conversation.closed';
const posted = 'message.posted';
const human = 'human' as const;
const agent = 'agent' as const;
const saved = {
  id: 'event',
  type: posted,
  subject: 'conversation-room',
  silo: 'test',
  source: 'server',
  time: '2026-10-10T12:00:00Z',
  correlation: {},
  data: { conversationId: 'room' },
};

function checksConversationSubject()
{
  assert.equal(conversationEventId(saved), 'room');
  const subject = 'participation-room';
  for (const type of [participantAdded, participantRemoved, conversationClosed]) {
    const access = { ...saved, subject, type };
    assert.equal(conversationEventId(access), 'room');
    const earlier = { ...saved, type };
    assert.equal(conversationEventId(earlier), 'room');
  }
  const wrongStream = { ...saved, subject };
  const invalid = conversationEventId.bind(undefined, wrongStream);
  assert.throws(invalid, 'Conversation subject mismatch');
}

test('accepts participation subjects only on membership and close events', checksConversationSubject);

function rejectsMalformedIdentity()
{
  const malformed = [null, false, [], {}, { conversationId: 42 }, { conversationId: '' }];
  for (const payload of malformed) {
    const event = { ...saved, data: payload };
    const invalid = conversationEventId.bind(undefined, event);
    assert.throws(invalid, 'Invalid conversation identity');
  }
  const missingSilo = { ...saved, silo: '' };
  const read = conversationEventId.bind(undefined, missingSilo);
  assert.throws(read, 'Invalid conversation identity');
}

test('rejects a missing silo or conversation identity', rejectsMalformedIdentity);

function checksPreferenceOwner()
{
  const principal = { kind: human, id: 'alice' };
  const preference = {
    ...saved,
    commandId: 'command',
    subject: 'chat-state-alice',
    principal,
    data: { memberId: 'alice' },
  };
  assert.isTrue(validPreferenceIdentity(preference));
  const invalid = [
    { ...preference, data: null },
    { ...preference, data: { memberId: 12 } },
    { ...preference, subject: 'chat-state-other' },
    { ...preference, principal: { kind: agent, id: 'alice' } },
    { ...preference, principal: { ...principal, id: 'other' } },
    { ...preference, principal: undefined },
    { ...preference, commandId: undefined },
  ];
  type InvalidPreferenceData = (typeof invalid)[number]['data'];
  for (const record of invalid) {
    const valid = validPreferenceIdentity<InvalidPreferenceData>(record);
    assert.isFalse(valid);
  }
}

test('ties a preference to a command from its human owner', checksPreferenceOwner);
