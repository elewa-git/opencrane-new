/** @file Pin the saved owner list and both generations of appointment records. */
import { assert, it } from 'vitest';

import {
  ownershipConfirmedSchema,
  ownershipEvents,
  ownershipSeededSchema,
  ownershipSteppedDownSchema,
  ownershipTransferredSchema,
} from '../src/ownership.ts';

const memberId = 'sam';
const ownerId = 'lee';
const appointment = { memberId, transferredBy: ownerId };
const pending = { ...appointment, awaitingConfirmation: true } as const;
const confirmation = { memberId, appointmentId: 'appoint-sam' };

function checksOwnerList()
{
  const seed = { ownerIds: [ownerId] };
  assert.deepEqual(ownershipSeededSchema.parse(seed), seed);
  const noOwners = { ownerIds: [] };
  assert.isFalse(ownershipSeededSchema.safeParse(noOwners).success);
  const stepDown = { memberId: ownerId };
  assert.deepEqual(ownershipSteppedDownSchema.parse(stepDown), stepDown);
  const extra = { ...stepDown, transferredBy: ownerId };
  assert.isFalse(ownershipSteppedDownSchema.safeParse(extra).success);
}

function keepsBothAppointmentsReadable()
{
  assert.deepEqual(ownershipTransferredSchema.parse(appointment), appointment);
  assert.deepEqual(ownershipTransferredSchema.parse(pending), pending);
  const unsupported = { ...appointment, awaitingConfirmation: false };
  assert.isFalse(ownershipTransferredSchema.safeParse(unsupported).success);
}

function checksConfirmation()
{
  assert.deepEqual(ownershipConfirmedSchema.parse(confirmation), confirmation);
  assert.isFalse(ownershipConfirmedSchema.safeParse(pending).success);
  const invalid = { ...confirmation, appointmentId: 'invalid/id' };
  assert.isFalse(ownershipConfirmedSchema.safeParse(invalid).success);
}

function identifiesStreams()
{
  const names = [
    'member.ownership_confirmed',
    'ownership.seeded',
    'ownership.transferred',
    'ownership.stepped_down',
  ];
  const streams = ['member', 'ownership', 'ownership', 'ownership'];
  assert.lengthOf(ownershipEvents, names.length);
  for (const [index, definition] of ownershipEvents.entries())
  {
    assert.equal(definition.type, names[index]);
    assert.equal(definition.stream, streams[index]);
  }
}

it('requires an initial owner and checks the member who stepped down', checksOwnerList);
it('distinguishes pending appointments from older records', keepsBothAppointmentsReadable);
it('links a confirmation to an appointment ID', checksConfirmation);
it('keeps the confirmation on the member stream', identifiesStreams);
