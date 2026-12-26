/** @file Check what the organisation can establish without choosing a requester and assistant. */
import { assert, it } from 'vitest';

import { settingsAvailability, settingsAvailabilitySchema } from '../src/availability.ts';

const wire = {
  unavailable: 'unavailable',
  missingParticipants: 'requester_assistant_required',
  allowed: 'allowed',
  approved: 'approved',
  current: 'current',
} as const;

function currentReview()
{
  const availability = settingsAvailability(true, 7);
  const expected = {
    status: wire.unavailable,
    reason: wire.missingParticipants,
    policy: wire.current,
    sequence: 7,
  };
  assert.deepEqual(availability, expected);
  assert.deepEqual(settingsAvailabilitySchema.parse(expected), expected);
}

function missingReview()
{
  const availability = settingsAvailability(false, 0);
  const expected = {
    status: wire.unavailable,
    reason: wire.missingParticipants,
    policy: wire.unavailable,
    sequence: 0,
  };
  assert.deepEqual(availability, expected);
  assert.deepEqual(settingsAvailabilitySchema.parse(expected), expected);
}

function unsupportedPermission()
{
  const availability = settingsAvailability(true, 7);
  const allowed = { ...availability, status: wire.allowed };
  const outOfOrder = { ...availability, sequence: -1 };
  const missingAssistant = { ...availability, reason: wire.approved };
  assert.isFalse(settingsAvailabilitySchema.safeParse(allowed).success);
  assert.isFalse(settingsAvailabilitySchema.safeParse(outOfOrder).success);
  assert.isFalse(settingsAvailabilitySchema.safeParse(missingAssistant).success);
}

it('keeps a current review separate from permission to call a tool', currentReview);
it('keeps the original position when there is no review', missingReview);
it('refuses a claimed permission or an invalid position in settings', unsupportedPermission);
