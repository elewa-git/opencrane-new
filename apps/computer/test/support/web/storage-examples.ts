/** @file Select the same volume workload in the host test and its isolated Docker helper. */

/** Give each storage test a distinct command line argument for the helper. */
export const StorageWorkload = {
  /** Save two large pages before collecting either reply. */
  Consecutive: 'consecutive',
  /** Fill the volume to force a partial write. */
  Full: 'full',
  /** Fetch four large pages at once. */
  Parallel: 'parallel',
} as const;
