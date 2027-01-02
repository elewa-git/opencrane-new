/** @file Define the ownership requests that can be made and how a stale one is refused. */
import { recordIdSchema } from '@opencrane/events-fields/ids';
import { z } from 'zod';
import { OwnershipAction } from '@opencrane/protocol-people-ownership';

const identifier = recordIdSchema;
const common = { commandId: identifier, expectedSequence: z.int().nonnegative().safe() };
/** Accept a request to appoint another owner or to step down. */
export const commandSchema = z.discriminatedUnion('action', [
  z.strictObject({ ...common, action: z.literal(OwnershipAction.Transfer), successorId: identifier }),
  z.strictObject({ ...common, action: z.literal(OwnershipAction.StepDown) }),
]);

/** Refuse a request that no longer fits the ownership history. The message is the reason code. */
export class OwnershipConflict extends Error {}
