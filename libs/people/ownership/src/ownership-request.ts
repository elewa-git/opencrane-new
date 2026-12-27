/** @file Define the ownership requests that can be made and how a stale one is refused. */
import { recordIdSchema } from '@opencrane/events-fields/ids';
import { z } from 'zod';

const identifier = recordIdSchema;
const common = { commandId: identifier, expectedSequence: z.int().nonnegative().safe() };
/** Accept a request to appoint another owner or to step down. */
export const commandSchema = z.discriminatedUnion('action', [
  z.object({ ...common, action: z.literal('transfer'), successorId: identifier }).strict(),
  z.object({ ...common, action: z.literal('step_down') }).strict(),
]);
/** Carry a checked request to the code that records it. */
export type Command = z.infer<typeof commandSchema>;

/** Refuse a request that no longer fits the ownership history. The message is the reason code. */
export class OwnershipConflict extends Error {}
