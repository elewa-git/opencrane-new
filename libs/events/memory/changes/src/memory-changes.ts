/** @file Identify changes to a saved fact and the worker's confirmation of cleanup. */

/** Keep the event names stable across writes, replay and cleanup retries. */
export const MemoryChangeEventType = {
  /** Save a new fact for the scope. */
  Written: 'memory.written',
  /** Replace a fact while retaining the reference to its previous revision. */
  Corrected: 'memory.corrected',
  /** Hide a fact before the worker removes its old text and keys. */
  Forgotten: 'memory.forgotten',
  /** Record whether cleanup finished for the original correction or removal. */
  CleanupRecorded: 'memory.cleanup_recorded',
} as const;

/** Preserve the reason saved with each replacement when replaying a correction. */
export const MemoryCorrectionReason = {
  /** A member supplied the replacement. */
  Human: 'human',
  /** A replacement combines earlier observations. */
  Merge: 'merge',
  /** A newer observation conflicts with the saved fact. */
  Contradiction: 'contradiction',
  /** A replacement records that the fact has expired. */
  Expiry: 'expiry',
} as const;
