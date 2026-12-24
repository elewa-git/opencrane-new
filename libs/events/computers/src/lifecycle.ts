/** @file Check saved changes to a Computer from its first claim through retirement. */
import { z } from 'zod';

import { id } from '@opencrane/events-fields';

const tokenId = z.string().regex(/^token:[A-Za-z0-9_-]+$/, 'tokenId must be a reference, never a token value');

/** Identify the first claim and the token reference issued for it. */
export const computerClaimed = 'computer.claimed';

/** Record the Computer assigned to an assistant and its token reference. */
export const computerClaimedDataSchema = z
  .object({ assistantId: id, computerId: id, sandboxUid: id.optional(), generation: z.int().positive(), tokenId })
  .strict();

/** Mark when the reconciler confirms that the Computer is ready to receive work. */
export const computerReady = 'computer.ready';

/** Identify a ready Computer, accepting earlier reports without a generation. */
export const computerReadyDataSchema = z.object({ assistantId: id, computerId: id, generation: z.int().positive().optional(), podUid: id.optional(), sandboxUid: id.optional() }).strict();

/** Keep the optional snapshot identifier with the suspension. */
export const computerSuspendedDataSchema = z
  .object({ assistantId: id, computerId: id, snapshotId: id.optional() })
  .strict();

/** Check the new token reference and the optional snapshot used to resume work. */
export const computerResumedDataSchema = z
  .object({ assistantId: id, computerId: id, tokenId, generation: z.int().positive().optional(), snapshotId: id.optional() })
  .strict();

/** Identify the assistant and Computer whose Pod disappeared. */
export const computerLostDataSchema = z.object({ assistantId: id, computerId: id }).strict();

/** Mark the end of this Computer's service, even if an older update arrives later. */
export const computerRetired = 'computer.retired';

/** Identify the Computer taken out of service and its assistant. */
export const computerRetiredDataSchema = z.object({ assistantId: id, computerId: id }).strict();

const lifecycleTypes = new Set([
  'computer.claimed', 'computer.ready', 'computer.suspended', 'computer.resumed',
  'computer.lost', 'computer.retired',
]);
/** Tell control and viewing activity apart from changes to the Computer itself. */
export function isComputerLifecycle(type: string) {
  return lifecycleTypes.has(type);
}
