/** @file Derive the Memory panel types from the checks that admit a reply. */
import type { z } from 'zod';

import type { MemoryReadStatus } from './read-values.ts';
import type { memoryDetailSchema, memoryPageSchema, memoryScopesSchema } from './reads.ts';

/** Describe a personal, group or assistant collection and the current right to read it. */
export type MemoryScope = z.infer<typeof memoryScopesSchema>['scopes'][number];
/** Keep checked facts, their count and the cursor for the following page together. */
export type MemoryPage = z.infer<typeof memoryPageSchema>;
/** Allow a limited row to identify a fact without revealing its text. */
export type MemoryPageFact = MemoryPage['facts'][number];
/** Distinguish a readable fact from a notice that its contents are unavailable. */
export type MemoryDetail = z.infer<typeof memoryDetailSchema>;
/** Expose the fact and the actions Server permits after excluding removal notices. */
export type ReadableMemoryDetail = Exclude<MemoryDetail, {
  /** Exclude removal notices so the caller can read the fact and its sources. */
  status: typeof MemoryReadStatus.Unavailable;
}>;
/** Identify the revision a member viewed before requesting a change. */
export type MemoryFact = ReadableMemoryDetail['fact'];
/** Describe whether the reader may still open the source of a saved fact. */
export type MemorySource = ReadableMemoryDetail['sources'][number];
type AvailableSource = Extract<MemorySource, {
  /** Only an accessible source may include a link to the original message. */
  status: typeof MemoryReadStatus.Available;
}>;
/** Locate a message only after a source passes the access check. */
export type MemorySourceReference = NonNullable<AvailableSource['reference']>;
