import { assert, it } from 'vitest';
import { clientMessageSchema, serverMessageSchema } from '../src/messages.ts';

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
