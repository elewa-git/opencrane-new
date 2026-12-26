/** @file Verify the writer and saved text of a tool request and its answer. */

import { assert, it } from 'vitest';

import { parseEventByType } from '@opencrane/events/parse';
import { addonRequestInputSchema, addonDecisionInputSchema }
  from '@opencrane/events-tools-requests';

const addonRequested = 'addon.requested';
const humanPrincipal = 'human';
const addonDecided = 'addon.decided';
const added = 'added';
const declined = 'declined';

const requestId = '00000000-0000-4000-8000-000000000001';
const requested = { id: requestId, source: 'opencrane-server',
  time: '2026-12-01T10:00:00.000Z', silo: 'test', subject: `addon-${requestId}`,
  type: addonRequested, commandId: requestId, correlation: {},
  principal: { kind: humanPrincipal, id: 'alice' },
  data: { requestId, name: 'Calendar', purpose: 'Plan my week', requestedBy: 'alice' } };

function requestIdentity()
{
  assert.isTrue(parseEventByType(requested).success);
  const wrongStream = { ...requested, subject: 'addon-other' };
  assert.isFalse(parseEventByType(wrongStream).success);
  const otherActor = { ...requested, principal: { kind: humanPrincipal, id: 'bob' } };
  assert.isFalse(parseEventByType(otherActor).success);
  const wrongSource = { ...requested, source: 'opencrane-computer' };
  assert.isFalse(parseEventByType(wrongSource).success);
  const decided = { ...requested, type: addonDecided,
    principal: { kind: humanPrincipal, id: 'admin' }, data: { requestId, decidedBy: 'admin',
      outcome: added, serverId: 'calendar' } };
  assert.isTrue(parseEventByType(decided).success);
  const wrongAdmin = { ...decided, principal: { kind: humanPrincipal, id: 'alice' } };
  assert.isFalse(parseEventByType(wrongAdmin).success);
}

it('binds each request and decision to its human actor and request stream', requestIdentity);

function storageSafeRequests()
{
  const input = { requestId, name: 'Calendar', purpose: 'Plan my week' };
  for (const invalid of ['\u0000', '\ud800'])
  {
    const invalidName = { ...input, name: invalid };
    assert.isFalse(addonRequestInputSchema.safeParse(invalidName).success);
    const invalidPurpose = { ...input, purpose: invalid };
    assert.isFalse(addonRequestInputSchema.safeParse(invalidPurpose).success);
    const link = `https://example.test/${invalid}`;
    const invalidLink = { ...input, link };
    assert.isFalse(addonRequestInputSchema.safeParse(invalidLink).success);
    const decision = { outcome: declined, reason: invalid };
    assert.isFalse(addonDecisionInputSchema.safeParse(decision).success);
  }
  const valid = { ...input, name: 'Calendar 📅', purpose: 'Plan the week\nwith my team' };
  assert.isTrue(addonRequestInputSchema.safeParse(valid).success);
}

it('rejects text that cannot be saved in the request read table', storageSafeRequests);

function refusesInvalidEventData()
{
  const invalid = { ...requested, data: { ...requested.data, name: '\u0000' } };
  function parseInvalid()
  {
    return parseEventByType(invalid);
  }
  assert.doesNotThrow(parseInvalid);
  assert.isFalse(parseInvalid().success);
}

it('returns an invalid-event result for bad request fields', refusesInvalidEventData);
