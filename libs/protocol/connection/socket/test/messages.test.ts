import { assert, it } from 'vitest';
import { realtimeMessageSchema } from '@opencrane/protocol-people-updates';
import { clientMessageSchema, serverMessageSchema } from '../src/messages.ts';

const sample = {
  hello: 'hello',
  error: 'error',
  validate: 'validateEvent',
  result: 'eventValidationResult',
  invalid: 'not-a-real-type',
  subscribe: 'subscribe',
  member: 'member',
  joined: 'joined',
  ready: 'ready',
  resync: 'resync',
  refused: 'refused',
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

const request = { type: sample.subscribe, topic: 'members', since: 42 };
const response = { topic: 'members', version: 1, position: 42, generation: 3 };
const member = {
  memberId: 'alice',
  email: 'alice@example.test',
  displayName: 'Alice',
  role: sample.member,
  status: sample.joined,
};

function acceptsMemberMessages()
{
  const parsed = clientMessageSchema.parse(request);
  assert.equal(parsed.type, sample.subscribe);

  for (const type of [sample.ready, sample.resync, sample.refused])
  {
    const update = { type, ...response };
    const result = serverMessageSchema.safeParse(update);
    assert.isTrue(result.success);
  }

  const joined = { type: sample.member, ...response, member };
  const reply = serverMessageSchema.safeParse(joined);
  assert.isTrue(reply.success);
}
it('accepts the versioned members protocol through the shared browser/server schemas',
  acceptsMemberMessages);

const invalidPositions = [-1, 0.5, Number.MAX_SAFE_INTEGER + 1, '42', null];

function refusesInvalidPosition(position: number | string | null)
{
  const subscription = { ...request, since: position };
  const incoming = clientMessageSchema.safeParse(subscription);
  assert.isFalse(incoming.success);

  const ready = { type: sample.ready, ...response, position, generation: 0 };
  const outgoing = realtimeMessageSchema.safeParse(ready);
  assert.isFalse(outgoing.success);
}
it.each(invalidPositions)('rejects invalid cursor %s in either direction', refusesInvalidPosition);

function refusesInvalidMessages()
{
  const otherSilo = { ...request, since: 0, silo: 'other' };
  const scoped = clientMessageSchema.safeParse(otherSilo);
  assert.isFalse(scoped.success);

  const otherTopic = { type: sample.subscribe, topic: 'other', since: 0 };
  const unsupported = clientMessageSchema.safeParse(otherTopic);
  assert.isFalse(unsupported.success);

  const noPosition = { type: sample.ready, topic: 'members', version: 1, generation: 0 };
  const incomplete = realtimeMessageSchema.safeParse(noPosition);
  assert.isFalse(incomplete.success);

  const versionTwo = { type: sample.ready, topic: 'members', version: 2, position: 0, generation: 0 };
  const newer = realtimeMessageSchema.safeParse(versionTwo);
  assert.isFalse(newer.success);
}
it('rejects other silos, unknown topics, missing positions and unknown versions',
  refusesInvalidMessages);
