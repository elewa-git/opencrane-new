/** @file Check how a personal profile recognises the same account and the same attempted change. */
import assert from 'node:assert/strict';
import { it } from 'vitest';

import { envelope } from '@opencrane/event-store/model-event';
import type { EventEnvelope } from '@opencrane/events-envelope/types';

import { sameAccountIdentity } from '../src/account.ts';
import { requireSameConnectionEvent } from '../src/append.ts';

const original = { issuer: 'https://first.example', subject: 'one' };
const memberId = 'member';
const profileId = 'work';
const serverId = 'reports';
const silo = 'example';
const conflict = 'Connection conflict';
const originalReference = 'secret:example';

/** Describe the expected event independently of the profile writer. */
const SavedProfile = {
  /** Confirm a profile creation only against the same attempted change. */
  Created: 'connection.created',
  /** Require the member who requested the change. */
  Human: 'human',
} as const;

it('requires both the issuer and the subject to recognise a verified account', function account()
{
  const anotherIssuer = { ...original, issuer: 'https://second.example' };
  const anotherSubject = { ...original, subject: 'two' };
  const copied = { ...original };
  assert.equal(sameAccountIdentity(original, copied), true);
  assert.equal(sameAccountIdentity(original, anotherIssuer), false);
  assert.equal(sameAccountIdentity(original, anotherSubject), false);
});

/** Keep credential contents outside this event, including for the synthetic profile. */
function originalChange()
{
  const subject = `connection-${memberId}-${serverId}-${profileId}`;
  const fields = { userId: memberId, serverId, profile: profileId, secretRef: originalReference };
  const event = envelope(silo, subject, SavedProfile.Created, fields);
  event.principal = { kind: SavedProfile.Human, id: memberId };
  return event;
}

/** Recheck every saved identifier before treating a retry as the original command. */
function rejectsChange(originalEvent: EventEnvelope, attempt: EventEnvelope)
{
  const saved = { event: originalEvent, sequence: 1 };
  function confirm()
  {
    requireSameConnectionEvent(saved, attempt);
  }
  const expected = new Error(conflict);
  assert.throws(confirm, expected);
}

it('accepts a repeated save with identical fields in a different order', function reordered()
{
  const event = originalChange();
  const saved = { event, sequence: 1 };
  const data = { secretRef: originalReference, profile: profileId, serverId, userId: memberId };
  const attempt = { ...event, data };
  requireSameConnectionEvent(saved, attempt);
});

it('refuses another member, silo, request or reference for a repeated save', function changed()
{
  const event = originalChange();
  const principal = { kind: SavedProfile.Human, id: 'another-member' };
  const data = { ...event.data, secretRef: 'secret:replacement' };
  const foreignMember = { ...event, principal };
  const foreignSilo = { ...event, silo: 'another-silo' };
  const otherRequest = { ...event, commandId: 'another-command' };
  const otherReference = { ...event, data };
  rejectsChange(event, foreignMember);
  rejectsChange(event, foreignSilo);
  rejectsChange(event, otherRequest);
  rejectsChange(event, otherReference);
});
