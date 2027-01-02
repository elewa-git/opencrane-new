/** @file Describe the saved details of a written or corrected memory. */
import type { memoryValueEventSchema } from '@opencrane/events-memory-records';

/** Describe why a memory may or may not appear in search results. */
export const MemoryContent = {
  /** The text can be searched. */
  Available: 'available',
  /** No key could open the record during replay. */
  Unavailable: 'unavailable',
  /** The record cannot be read safely. */
  Quarantined: 'quarantined',
  /** A deletion prevents any older write from restoring this fact. */
  Erased: 'erased',
  /** A newer revision replaced this one. */
  Superseded: 'superseded',
} as const;

/** Allow only known search states when storing a memory. */
export type MemoryContent = typeof MemoryContent[keyof typeof MemoryContent];

/** Identify the change independently of whether the fact can still be read. */
export const MemoryChange = {
  /** A new memory was saved. */
  Written: 'written',
  /** An earlier memory was corrected. */
  Corrected: 'corrected',
  /** A member asked to forget this fact. */
  Forgotten: 'forgotten',
  /** An older record lacked the fields needed to show it safely. */
  Quarantined: MemoryContent.Quarantined,
} as const;

/** Include the older records that lack an owner and revision. */
export type SavedMemoryWrite = ReturnType<typeof memoryValueEventSchema.parse>['data'];

/** Describe a record with an owner, a revision and links to earlier memories. */
export type MemoryWrite = Extract<SavedMemoryWrite, {
  /** Pick out the records that carry these details. */
  schemaVersion: 1;
}>;
