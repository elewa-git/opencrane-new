/** @file Build the saved Memory input used by the nightly scan and its dispatcher test. */
import { createHash } from 'node:crypto';

import { memoryWrittenDataSchema, memoryWrittenExample } from '@opencrane/events-memory-records';
import { memoryScopeId } from '@opencrane/projections-memory-key-custody';

/** Use the same personal scope as the facts in the saved history. */
export const personalScope = memoryWrittenDataSchema.shape.scopeKind.enum.person;

/** Identify Alice’s private history in the test installation. */
export const scopeId = memoryScopeId('test', personalScope, 'alice');

/** Save the initial input an hour before the scan begins. */
export const savedBeforeScan = '2026-10-12T01:00:00Z';

/** Start each fixture on the same calendar day. */
export const firstDate = '2026-10-12';

/** Expect a retry when the projection has not caught up with the saved log. */
export const metadataLag = 'Nightly memory metadata is behind the event log';

/** Advance the test clock by one second on each queue poll. */
export const oneSecond = 1_000;

/** Keep the expected nightly actions independent of the worker that selects them. */
export const Review = {
  /** A saved night is waiting for the dispatcher to request its allowance. */
  Due: 'due',
  /** The worker could not run a review for the selected records. */
  Refused: 'refused',
  /** The member has no changes to apply for these records. */
  NoChanges: 'no_changes',
  /** The scheduled review can no longer start. */
  Missed: 'missed',
  /** The worker recorded its input and is waiting for the result. */
  Prepared: 'prepared',
} as const;

/** Build a saved revision with the key identifier expected for this exact scope. */
export function written(memoryId = memoryWrittenExample.memoryId)
{
  const fields = ['test', scopeId, personalScope, 'alice', memoryId, 1];
  const hash = createHash('sha256');
  const encoded = JSON.stringify(fields);
  hash.update(encoded);
  const keyDigest = hash.digest('hex');
  return { ...memoryWrittenExample, scopeId, memoryId, keyId: `key:${keyDigest}` };
}

/** Tie this member's review to the same assistant, payer and one euro cap for each run. */
export function nightlyBinding()
{
  return { scopeId, scopeKind: personalScope, ownerId: 'alice', memberId: 'alice',
    assistantId: 'assistant', payingGroupId: 'sales', enabled: true,
    acceptedCapCents: 100, revision: 1 };
}
