import { expect, it } from 'vitest';
import { parseEventByType } from '../src/index.ts';

const requestId = '00000000-0000-4000-8000-000000000001';
const requested = { id: requestId, source: 'opencrane-server',
  time: '2026-12-01T10:00:00.000Z', silo: 'test', subject: `addon-${requestId}`,
  type: 'addon.requested', commandId: requestId, correlation: {},
  principal: { kind: 'human', id: 'alice' },
  data: { requestId, name: 'Calendar', purpose: 'Plan my week', requestedBy: 'alice' } };

function requestIdentity() {
  expect(parseEventByType(requested).success).toBe(true);
  expect(parseEventByType({ ...requested, subject: 'addon-other' }).success).toBe(false);
  const otherActor = { ...requested, principal: { kind: 'human', id: 'bob' } };
  expect(parseEventByType(otherActor).success).toBe(false);
  expect(parseEventByType({ ...requested, source: 'opencrane-computer' }).success).toBe(false);
  const decided = { ...requested, type: 'addon.decided',
    principal: { kind: 'human', id: 'admin' }, data: { requestId, decidedBy: 'admin',
      outcome: 'added', serverId: 'calendar' } };
  expect(parseEventByType(decided).success).toBe(true);
  const wrongAdmin = { ...decided, principal: { kind: 'human', id: 'alice' } };
  expect(parseEventByType(wrongAdmin).success).toBe(false);
}

it('binds each request and decision to its human actor and request stream', requestIdentity);
