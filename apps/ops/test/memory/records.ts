/** @file Keep independent examples of the saved records read by Memory workers. */

/** Pin the event names used to construct and inspect the test history. */
export const MemoryRecord = {
  /** Store the first revision of a fact. */
  Written: 'memory.written',
  /** Replace a revision and invalidate any dependent revisions. */
  Corrected: 'memory.corrected',
  /** Remove a memory and prevent its earlier revisions from being read. */
  Forgotten: 'memory.forgotten',
  /** Record the result of deleting the affected keys. */
  Cleanup: 'memory.cleanup_recorded',
  /** Record the member's choice of assistant for nightly review. */
  Bound: 'memory.maintenance_bound',
  /** Record what happened on the scheduled night. */
  Reviewed: 'memory.maintenance_recorded',
} as const;

/** Name the actors who can appear in the saved examples. */
export const MemoryActor = {
  /** The member requested a change. */
  Human: 'human',
  /** An automated worker completed a task. */
  System: 'system',
} as const;
