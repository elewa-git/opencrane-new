/** @file Validate the owner list, proposed changes and saved receipts for People. */
import { z } from 'zod';

import { recordIdSchema } from '@opencrane/events-fields/ids';
import {
  OwnershipEventType,
  ownershipSteppedDownSchema,
  ownershipTransferredSchema,
} from '@opencrane/events-people-ownership';

const memberId = recordIdSchema;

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
  displayName: z.string(),
  role: z.literal('owner'),
});

/** Keep the list position and readiness flag Web needs before offering a change. */
export const ownershipResponseSchema = z.object({
  status: z.literal('current'),
  owners: z.array(ownershipOwnerSchema),
  sequence: z.number().int().nonnegative(),
  viewer: z.object({ memberId, role: z.enum(['owner', 'admin']) }),
  ready: z.boolean(),
});

/** Reject extra fields and require a successor only when appointing a new owner. */
export const ownershipCommandSchema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal(OwnershipAction.Transfer),
    commandId: memberId,
    expectedSequence: z.number().int().nonnegative(),
    successorId: memberId,
  }).strict(),
  z.object({
    action: z.literal(OwnershipAction.StepDown),
    commandId: memberId,
    expectedSequence: z.number().int().nonnegative(),
  }).strict(),
]);

/** A receipt can precede both the list update and the permission check. */
const receipt = z.object({
  status: z.literal('appended'),
  commandId: memberId,
  changeId: z.string().min(1),
  sequence: z.number().int().nonnegative(),
  recordedAt: z.string().datetime({ offset: true }),
  actorId: memberId.optional(),
  projection: z.object({
    content: z.enum(['current', 'applying']),
    iam: z.enum(['current', 'applying']),
  }).optional(),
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
