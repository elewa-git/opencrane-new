/** @file Validate the owner list, proposed changes and saved receipts for People. */
import { z } from 'zod';

import { recordIdSchema } from '@opencrane/events-fields/ids';
import {
  OwnershipEventType,
  ownershipSteppedDownSchema,
  ownershipTransferredSchema,
} from '@opencrane/events-people-ownership';

const memberId = recordIdSchema;
const text = z.string();
const changeId = text.min(1);
const timeZone = { offset: true };
const recordedAt = text.datetime(timeZone);

// A new ownership stream starts at zero before the first appointment.
const numericPosition = z.number();
const integer = numericPosition.int();
const sequence = integer.nonnegative();

/** Keep the two changes distinct when preparing a command for the ownership stream. */
export const OwnershipAction = {
  /** Appoint another owner while retaining ownership. */
  Transfer: 'transfer',
  /** Return to the admin role while another owner remains. */
  StepDown: 'step_down',
} as const;

/** Identify one owner as shown to an authorised reader. */
export const ownershipOwnerSchema = z.object({
  memberId,
  displayName: text,
  role: z.literal('owner'),
});

/** Keep the list position and readiness flag Web needs before offering a change. */
export const ownershipResponseSchema = z.object({
  status: z.literal('current'),
  owners: z.array(ownershipOwnerSchema),
  sequence,
  viewer: z.object({ memberId, role: z.enum(['owner', 'admin']) }),
  ready: z.boolean(),
});

const transfer = z.strictObject({
  action: z.literal(OwnershipAction.Transfer),
  commandId: memberId,
  expectedSequence: sequence,
  successorId: memberId,
});
const stepDown = z.strictObject({
  action: z.literal(OwnershipAction.StepDown),
  commandId: memberId,
  expectedSequence: sequence,
});

/** Reject extra fields and require a successor only when appointing a new owner. */
export const ownershipCommandSchema = z.discriminatedUnion('action', [transfer, stepDown]);

const projectionState = z.enum(['current', 'applying']);
const projection = z.object({ content: projectionState, iam: projectionState });

/** A receipt can precede both the list update and the permission check. */
const receipt = z.object({
  status: z.literal('appended'),
  commandId: memberId,
  changeId,
  sequence,
  recordedAt,
  actorId: memberId.optional(),
  projection: projection.optional(),
});

/** Read each receipt with the same data checks used when recording its event. */
export const ownershipChangeSchema = z.discriminatedUnion('type', [
  receipt.extend({
    type: z.literal(OwnershipEventType.Transferred),
    data: ownershipTransferredSchema,
  }),
  receipt.extend({
    type: z.literal(OwnershipEventType.SteppedDown),
    data: ownershipSteppedDownSchema,
  }),
]);
