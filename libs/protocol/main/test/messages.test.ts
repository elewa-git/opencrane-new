import { assert, it } from 'vitest';
import {
  errorMessageSchema,
  eventValidationResultSchema,
  helloEchoSchema,
  helloMessageSchema,
  validateEventMessageSchema,
} from '@opencrane/protocol-connection-checks';
import { clientMessageSchema, serverMessageSchema } from '../src/messages.ts';

const wire = {
  greeting: 'hello',
  problem: 'error',
  request: 'validateEvent',
  result: 'eventValidationResult',
} as const;

const wireValidationFailure = 'unknown_event_type';

function acceptsGreeting()
{
  const request = { type: wire.greeting, text: 'hi' };
  assert.isTrue(helloMessageSchema.safeParse(request).success);
}

function rejectsEmptyGreeting()
{
  const request = { type: wire.greeting, text: '' };
  assert.isFalse(helloMessageSchema.safeParse(request).success);
}

function rejectsGreetingWithExtraFields()
{
  const request = { type: wire.greeting, text: 'hi', extra: true };
  assert.isFalse(helloMessageSchema.safeParse(request).success);
}

function checksEchoTime()
{
  const reply = { type: wire.greeting, text: 'hi', echoedAt: '2026-09-30T10:00:00.000Z' };
  const malformed = { ...reply, echoedAt: 'not a date' };
  assert.isTrue(helloEchoSchema.safeParse(reply).success);
  assert.isFalse(helloEchoSchema.safeParse(malformed).success);
}

function rejectsEmptyError()
{
  const reply = { type: wire.problem, message: '' };
  assert.isFalse(errorMessageSchema.safeParse(reply).success);
}

function explainsRefusal()
{
  const reply = { type: wire.result, valid: false, reason: wireValidationFailure };
  assert.isTrue(eventValidationResultSchema.safeParse(reply).success);
}

it('accepts a well-formed hello', acceptsGreeting);
it('rejects an empty text', rejectsEmptyGreeting);
it('rejects an unknown extra field on a greeting', rejectsGreetingWithExtraFields);
it('requires an ISO timestamp with an offset', checksEchoTime);
it('requires a non-empty error message', rejectsEmptyError);
it('accepts a failure with a reason', explainsRefusal);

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

const sample = {
  hello: 'hello',
  error: 'error',
  validate: 'validateEvent',
  result: 'eventValidationResult',
  invalid: 'not-a-real-type',
} as const;

function acceptsSocketReplies()
{
  const hello = { type: sample.hello, text: 'hi', echoedAt: '2026-09-30T10:00:00.000Z' };
  const error = { type: sample.error, message: 'oops' };
  const result = { type: sample.result, valid: true };
  assert.isTrue(serverMessageSchema.safeParse(hello).success);
  assert.isTrue(serverMessageSchema.safeParse(error).success);
  assert.isTrue(serverMessageSchema.safeParse(result).success);
}

function rejectsUnrecognisedReply()
{
  const reply = { type: sample.invalid };
  assert.isFalse(serverMessageSchema.safeParse(reply).success);
}

function checksSocketRequests()
{
  const hello = { type: sample.hello, text: 'hi' };
  const check = { type: sample.validate, event: { any: 'thing' } };
  const error = { type: sample.error, message: 'nope' };
  assert.isTrue(clientMessageSchema.safeParse(hello).success);
  assert.isTrue(clientMessageSchema.safeParse(check).success);
  assert.isFalse(clientMessageSchema.safeParse(error).success);
}

it('accepts greetings, errors and event results from Server', acceptsSocketReplies);
it('rejects a reply with an unrecognised message type', rejectsUnrecognisedReply);
it('accepts a greeting and event request from clients but refuses an error', checksSocketRequests);
