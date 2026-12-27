/** @file Describe the saved details of a written or corrected memory. */
import type { memoryValueEventSchema } from '@opencrane/events-memory-records';

/** Include the older records that lack an owner and revision. */
export type SavedMemoryWrite = ReturnType<typeof memoryValueEventSchema.parse>['data'];

/** Describe a record with an owner, a revision and links to earlier memories. */
export type MemoryWrite = Extract<SavedMemoryWrite, {
  /** Pick out the records that carry these details. */
  schemaVersion: 1;
}>;
