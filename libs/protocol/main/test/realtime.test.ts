import { assert, it } from 'vitest';
import { realtimeMessageSchema } from '@opencrane/protocol-people-updates';
import { clientMessageSchema, serverMessageSchema } from '../src/messages.ts';

const request = { type: 'subscribe', topic: 'members', since: 42 };
const response = { topic: 'members', version: 1, position: 42, generation: 3 };
const member = {
  memberId: 'alice',
  email: 'alice@example.test',
  displayName: 'Alice',
  role: 'member',
  status: 'joined',
};

function acceptsMemberMessages()
{
  const parsed = clientMessageSchema.parse(request);
  assert.equal(parsed.type, 'subscribe');

  for (const type of ['ready', 'resync', 'refused'])
  {
    const update = { type, ...response };
    const result = serverMessageSchema.safeParse(update);
    assert.isTrue(result.success);
  }

  const joined = { type: 'member', ...response, member };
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

  const ready = { type: 'ready', ...response, position, generation: 0 };
  const outgoing = realtimeMessageSchema.safeParse(ready);
  assert.isFalse(outgoing.success);
}
it.each(invalidPositions)('rejects invalid cursor %s in either direction', refusesInvalidPosition);

function refusesInvalidMessages()
{
  const otherSilo = { ...request, since: 0, silo: 'other' };
  const scoped = clientMessageSchema.safeParse(otherSilo);
  assert.isFalse(scoped.success);

  const otherTopic = { type: 'subscribe', topic: 'other', since: 0 };
  const unsupported = clientMessageSchema.safeParse(otherTopic);
  assert.isFalse(unsupported.success);

  const noPosition = { type: 'ready', topic: 'members', version: 1, generation: 0 };
  const incomplete = realtimeMessageSchema.safeParse(noPosition);
  assert.isFalse(incomplete.success);

  const versionTwo = { type: 'ready', topic: 'members', version: 2, position: 0, generation: 0 };
  const newer = realtimeMessageSchema.safeParse(versionTwo);
  assert.isFalse(newer.success);
}
it('rejects other silos, unknown topics, missing positions and unknown versions',
  refusesInvalidMessages);
