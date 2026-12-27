/** @file Describe when a check of current access began. */
/** Select the access deadline for each Memory operation before checking any grants. */
export const MemoryAccessWindow = {
  /** Allow the initial read to wait for the active turn and its saved permissions. */
  InitialRead: 'initial_memory_read',
  /** Keep a Remember write within its original access deadline. */
  Remember: 'remember_write',
} as const;

/** Record the start of the permission check for the first delivery of saved facts. */
export type InitialMemoryReadStart = {
  /** Apply the initial delivery limit. */
  kind: typeof MemoryAccessWindow.InitialRead;
  /** Measure elapsed time on the caller’s monotonic clock. */
  started: number;
};

/** Identify the short access check that protects a single Remember command. */
export type RememberWriteStart = {
  /** Apply the Remember write limit. */
  kind: typeof MemoryAccessWindow.Remember;
  /** Measure elapsed time on the caller’s monotonic clock. */
  started: number;
};

/** Give the start time alone for the ordinary limit, or name the Memory operation being checked. */
export type AuthorityStart = number | InitialMemoryReadStart | RememberWriteStart;
