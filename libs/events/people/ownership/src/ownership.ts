/** @file Check ownership appointments and confirmations when writing or replaying a record. */

import { recordIdSchema } from '@opencrane/events-fields/ids';
import { z } from 'zod';
import { event } from '@opencrane/events-definitions';

const memberId = recordIdSchema;
/** Require at least one owner when starting the ownership stream. */
export const ownershipSeededSchema = z.object({
  ownerIds: z.array(memberId).min(1),
}).strict();
/** Read a new appointment or a saved appointment made before confirmation was required. */
export const ownershipTransferredSchema = z.object({
  memberId, transferredBy: memberId, awaitingConfirmation: z.literal(true).optional(),
}).strict();
/** Identify the owner who stepped down and became an administrator. */
export const ownershipSteppedDownSchema = z.object({ memberId }).strict();

/** Link the member receiving ownership to the event that requested the appointment. */
export const ownershipConfirmedSchema = z.object({ memberId, appointmentId: memberId }).strict();

/** Register the ownership changes and the confirmation saved on the member stream. */
export const ownershipEvents = [
  event('member.ownership_confirmed', 'member', 'An active member became a confirmed owner.',
    ownershipConfirmedSchema, { memberId: 'bob', appointmentId: 'appointment-bob' }),
  event('ownership.seeded', 'ownership', 'The current owners were seeded under a migration fence.',
    ownershipSeededSchema, { ownerIds: ['alice'] }),
  event('ownership.transferred', 'ownership', 'An owner requested an appointment and retained ownership.',
    ownershipTransferredSchema, { memberId: 'bob', transferredBy: 'alice' }),
  event('ownership.stepped_down', 'ownership', 'An owner became an Admin while another owner remained.',
    ownershipSteppedDownSchema, { memberId: 'alice' }),
];
