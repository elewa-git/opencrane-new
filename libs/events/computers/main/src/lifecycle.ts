/** @file Check saved changes to a Computer from its first claim through retirement. */
import { z } from 'zod';

import { id } from '@opencrane/events-fields';

const identity = { assistantId: id, computerId: id };
const integer = z.int();
const generation = integer.positive();
const text = z.string();
const tokenReferenceRequired = 'tokenId must be a reference, never a token value';
const tokenId = text.regex(/^token:[A-Za-z0-9_-]+$/, tokenReferenceRequired);

/** Identify the stream of lifecycle and turn events for one assistant’s Computer. */
export const computerStream = 'computer';

/** Identify the first claim and the token reference issued for it. */
export const computerClaimed = 'computer.claimed';

/** Record the Computer assigned to an assistant and its token reference. */
export const computerClaimedDataSchema = z.strictObject({
  ...identity,
  sandboxUid: id.optional(),
  generation,
  tokenId,
});

/** Mark when the reconciler confirms that the Computer is ready to receive work. */
export const computerReady = 'computer.ready';

/** Identify a ready Computer, accepting earlier reports without a generation. */
export const computerReadyDataSchema = z.strictObject({
  ...identity,
  generation: generation.optional(),
  podUid: id.optional(),
  sandboxUid: id.optional(),
});

/** Mark a Computer that is paused until its next wake request. */
export const computerSuspended = 'computer.suspended';

/** Keep the optional snapshot identifier with the suspension. */
export const computerSuspendedDataSchema = z.strictObject({
  ...identity,
  snapshotId: id.optional(),
});

/** Mark the return of a paused Computer to active work. */
export const computerResumed = 'computer.resumed';

/** Check the new token reference and the optional snapshot used to resume work. */
export const computerResumedDataSchema = z.strictObject({
  ...identity,
  tokenId,
  generation: generation.optional(),
  snapshotId: id.optional(),
});

/** Mark the loss of a Computer so outstanding calls can be checked. */
export const computerLost = 'computer.lost';

/** Identify the assistant and Computer whose Pod disappeared. */
export const computerLostDataSchema = z.strictObject(identity);

/** Mark the end of this Computer's service, even if an older update arrives later. */
export const computerRetired = 'computer.retired';

/** Identify the Computer taken out of service and its assistant. */
export const computerRetiredDataSchema = z.strictObject(identity);

const lifecycleTypes = new Set<string>([
  computerClaimed, computerReady, computerSuspended, computerResumed, computerLost, computerRetired,
]);

/** Tell control and viewing activity apart from changes to the Computer itself. */
export function isComputerLifecycle(type: string): boolean
{
  return lifecycleTypes.has(type);
}

type ComputerRecord = { readonly event: { readonly type: string } };

/** Select state transitions from stored records without depending on the event store. */
export function containsLifecycleEvent(row: ComputerRecord): boolean
{
  return isComputerLifecycle(row.event.type);
}
