/** @file Check ownership appointments and confirmations when writing or replaying a record. */

import { z } from 'zod';

import { event } from '@opencrane/events-definitions';
import { recordIdSchema } from '@opencrane/events-fields/ids';

/** Select a saved ownership change when checking a receipt or rebuilding a member list. */
export const OwnershipEventType = {
  /** A member received ownership after an active membership check. */
  Confirmed: 'member.ownership_confirmed',
  /** An installation saved its initial list of owners. */
  Seeded: 'ownership.seeded',
  /** An owner appointed a member while retaining their own role. */
  Transferred: 'ownership.transferred',
  /** An owner became an administrator while another owner remained. */
  SteppedDown: 'ownership.stepped_down',
} as const;

const memberId = recordIdSchema;
const ownerIds = z.array(memberId);
const requiresConfirmation = z.literal(true);

/** Require at least one owner when starting the ownership stream. */
export const ownershipSeededSchema = z.strictObject({
  ownerIds: ownerIds.min(1),
});

/** Read a new appointment or a saved appointment made before confirmation was required. */
export const ownershipTransferredSchema = z.strictObject({
  memberId,
  transferredBy: memberId,
  awaitingConfirmation: requiresConfirmation.optional(),
});

/** Identify the owner who stepped down and became an administrator. */
export const ownershipSteppedDownSchema = z.strictObject({ memberId });

/** Link the member receiving ownership to the event that requested the appointment. */
export const ownershipConfirmedSchema = z.strictObject({ memberId, appointmentId: memberId });

const ownershipStream = 'ownership';
const memberStream = 'member';
const confirmation = { memberId: 'bob', appointmentId: 'appointment-bob' };
const initialOwners = { ownerIds: ['alice'] };
const appointment = { memberId: 'bob', transferredBy: 'alice' };
const stepDown = { memberId: 'alice' };

/** Register the ownership changes and the confirmation saved on the member stream. */
export const ownershipEvents = [
  event(
    OwnershipEventType.Confirmed,
    memberStream,
    'An active member became a confirmed owner.',
    ownershipConfirmedSchema,
    confirmation,
  ),
  event(
    OwnershipEventType.Seeded,
    ownershipStream,
    'The current owners were seeded under a migration fence.',
    ownershipSeededSchema,
    initialOwners,
  ),
  event(
    OwnershipEventType.Transferred,
    ownershipStream,
    'An owner requested an appointment and retained ownership.',
    ownershipTransferredSchema,
    appointment,
  ),
  event(
    OwnershipEventType.SteppedDown,
    ownershipStream,
    'An owner became an Admin while another owner remained.',
    ownershipSteppedDownSchema,
    stepDown,
  ),
];
