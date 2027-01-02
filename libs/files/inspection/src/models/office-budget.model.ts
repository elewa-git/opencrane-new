/** @file Describe the limits shared by an Office file and the files inside it. */

/**
 * Count what has been unpacked so far for one upload.
 * Files embedded in a document add to the same count, so nesting cannot avoid the limits.
 */
export type OfficeBudget = {
  /** Total unpacked size in bytes. */
  bytes: number;
  /** Number of parts found. */
  parts: number;
};
