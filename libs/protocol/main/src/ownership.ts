import {
  ownershipSteppedDownSchema, ownershipTransferredSchema, recordIdSchema,
} from '@opencrane/events';
import { z } from 'zod';

const memberId = recordIdSchema;

/** Keep the two changes distinct when preparing a command for the ownership stream. */
export const OwnershipAction = {
  /** Appoint another owner while retaining ownership. */
  Transfer: 'transfer',
  /** Return to the admin role while another owner remains. */
  StepDown: 'step_down',
} as const;

export const ownershipOwnerSchema = z.object({
  memberId,
  displayName: z.string(),
  role: z.literal('owner'),
});

export const ownershipResponseSchema = z.object({
  status: z.literal('current'),
  owners: z.array(ownershipOwnerSchema),
  sequence: z.number().int().nonnegative(),
  viewer: z.object({ memberId, role: z.enum(['owner', 'admin']) }),
  ready: z.boolean(),
});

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
    type: z.literal('ownership.transferred'),
    data: ownershipTransferredSchema,
  }),
  receipt.extend({
    type: z.literal('ownership.stepped_down'),
    data: ownershipSteppedDownSchema,
  }),
]);
