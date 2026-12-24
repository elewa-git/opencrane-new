import { expect, it } from 'vitest';
import { parseEventByType } from '../src/parse.ts';
import { addonRequestInputSchema, addonDecisionInputSchema } from '../src/addon-requests.ts';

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

function storageSafeRequests() {
  const input = { requestId, name: 'Calendar', purpose: 'Plan my week' };
  for (const invalid of ['\u0000', '\ud800']) {
    expect(addonRequestInputSchema.safeParse({ ...input, name: invalid }).success).toBe(false);
    expect(addonRequestInputSchema.safeParse({ ...input, purpose: invalid }).success).toBe(false);
    const link = `https://example.test/${invalid}`;
    expect(addonRequestInputSchema.safeParse({ ...input, link }).success).toBe(false);
    const decision = { outcome: 'declined', reason: invalid };
    expect(addonDecisionInputSchema.safeParse(decision).success).toBe(false);
  }
  const valid = { ...input, name: 'Calendar 📅', purpose: 'Plan the week\nwith my team' };
  expect(addonRequestInputSchema.safeParse(valid).success).toBe(true);
}

it('rejects text that cannot be saved in the request read table', storageSafeRequests);

function refusesInvalidEventData() {
  const invalid = { ...requested, data: { ...requested.data, name: '\u0000' } };
  function parseInvalid() {
    return parseEventByType(invalid);
  }
  expect(parseInvalid).not.toThrow();
  expect(parseInvalid().success).toBe(false);
}

it('returns an invalid-event result for bad request fields', refusesInvalidEventData);
