import { expect, test } from 'vitest';
import { envelope } from '../src/index.ts';

function keepsCommandIdentity() {
  const payload = {
    memberId: 'alice', email: 'alice@example.test', displayName: 'Alice', role: 'member',
  };
  const recordedAt = new Date('2026-10-02T12:00:00.000Z');
  const event = envelope('test', 'member-alice', 'member.joined', payload, 'cmd-123', recordedAt);
  expect(event).toMatchObject({
    id: 'cmd-123',
    commandId: 'cmd-123',
    source: 'models',
    principal: { kind: 'system', id: 'models' },
    silo: 'test',
    time: recordedAt.toISOString(),
    subject: 'member-alice',
    data: payload,
  });
}

test('preserves the Models source and original command identity', keepsCommandIdentity);

function refusesInvalidEvent() {
  function buildInvalidEvent() {
    envelope('test', 'member-alice', 'member.joined', {});
  }
  expect(buildInvalidEvent).toThrow('Invalid model event');
}

test('validates the payload before returning a model event', refusesInvalidEvent);
