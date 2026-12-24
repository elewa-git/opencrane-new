import { assert, describe, expect, it } from 'vitest';
import {
  errorMessageSchema,
  eventValidationResultSchema,
  helloEchoSchema,
  helloMessageSchema,
  validateEventMessageSchema,
} from '@opencrane/protocol-connection-checks';
import { clientMessageSchema, serverMessageSchema } from '../src/messages.ts';

describe('hello message', () => {
  it('accepts a well-formed hello', () => {
    const result = helloMessageSchema.safeParse({ type: 'hello', text: 'hi' });
    expect(result.success).toBe(true);
  });

  it('rejects an empty text', () => {
    const result = helloMessageSchema.safeParse({ type: 'hello', text: '' });
    expect(result.success).toBe(false);
  });

  it('rejects an unknown extra field (schema is strict)', () => {
    const result = helloMessageSchema.safeParse({ type: 'hello', text: 'hi', extra: true });
    expect(result.success).toBe(false);
  });
});

describe('hello echo', () => {
  it('requires an ISO timestamp with an offset', () => {
    const good = helloEchoSchema.safeParse({ type: 'hello', text: 'hi', echoedAt: '2026-09-30T10:00:00.000Z' });
    expect(good.success).toBe(true);

    const bad = helloEchoSchema.safeParse({ type: 'hello', text: 'hi', echoedAt: 'not a date' });
    expect(bad.success).toBe(false);
  });
});

describe('error message', () => {
  it('requires a non-empty message', () => {
    const result = errorMessageSchema.safeParse({ type: 'error', message: '' });
    expect(result.success).toBe(false);
  });
});

describe('eventValidationResult', () => {
  it('accepts a failure with a reason', () => {
    const result = eventValidationResultSchema.safeParse({
      type: 'eventValidationResult',
      valid: false,
      reason: 'unknown_event_type',
    });
    expect(result.success).toBe(true);
  });
});

const wire = {
  greeting: 'hello',
  problem: 'error',
  request: 'validateEvent',
  result: 'eventValidationResult',
} as const;

function rejectsExtraFields()
{
  const greeting = { type: wire.greeting, text: 'Hello', echoedAt: '2026-09-30T10:00:00Z' };
  const echoed = { ...greeting, private: true };
  assert.isFalse(helloEchoSchema.safeParse(echoed).success);
  const error = { type: wire.problem, message: 'Missing value', private: true };
  assert.isFalse(errorMessageSchema.safeParse(error).success);
  const validation = { type: wire.request, event: {}, private: true };
  assert.isFalse(validateEventMessageSchema.safeParse(validation).success);
  const result = { type: wire.result, valid: false, private: true };
  assert.isFalse(eventValidationResultSchema.safeParse(result).success);
}

function checksValidation()
{
  const event = { revision: 1, details: ['tea', true, null] };
  const request = { type: wire.request, event };
  const checked = validateEventMessageSchema.parse(request);
  assert.strictEqual(checked.event, event);
  const missing = { type: wire.request };
  assert.isFalse(validateEventMessageSchema.safeParse(missing).success);
  const accepted = { type: wire.result, valid: true };
  assert.isTrue(eventValidationResultSchema.safeParse(accepted).success);
  const wrongResult = { type: wire.result, valid: 'yes' };
  assert.isFalse(eventValidationResultSchema.safeParse(wrongResult).success);
}

it('keeps every reply and validation request strict', rejectsExtraFields);
it('preserves the event for the registry and accepts only boolean outcomes', checksValidation);

describe('serverMessageSchema', () => {
  it('matches any one of the three server message shapes', () => {
    const hello = serverMessageSchema.safeParse({ type: 'hello', text: 'hi', echoedAt: '2026-09-30T10:00:00.000Z' });
    const error = serverMessageSchema.safeParse({ type: 'error', message: 'oops' });
    const result = serverMessageSchema.safeParse({ type: 'eventValidationResult', valid: true });
    expect(hello.success).toBe(true);
    expect(error.success).toBe(true);
    expect(result.success).toBe(true);
  });

  it('rejects a message that matches none of them', () => {
    const result = serverMessageSchema.safeParse({ type: 'not-a-real-type' });
    expect(result.success).toBe(false);
  });
});

describe('clientMessageSchema', () => {
  it('matches hello and validateEvent, nothing else', () => {
    expect(clientMessageSchema.safeParse({ type: 'hello', text: 'hi' }).success).toBe(true);
    expect(clientMessageSchema.safeParse({ type: 'validateEvent', event: { any: 'thing' } }).success).toBe(true);
    expect(clientMessageSchema.safeParse({ type: 'error', message: 'nope' }).success).toBe(false);
  });
});
