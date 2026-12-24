/** @file Check the data a reader may use before and after selecting an event schema. */
import { assert, expect, expectTypeOf, test } from 'vitest';
import { z } from 'zod';
import type { EventDefinition, EventPayload } from '@opencrane/events-definitions/types';
import type { EventEnvelope } from '@opencrane/events-envelope/types';
import { data, readEventFields } from '@opencrane/events-envelope/fields';
import { conversationEventId, validPreferenceIdentity } from '../src/conversation.ts';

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
