/** @file Require the same sort keys for visible chat rows and the welcome conversation. */

/** Supply only the positions, keeping the member and message content out of the comparison. */
export type ListMatch = {
  /** Sort by the latest activity, then by the second position when the first values match. */
  position: [number, number];
};
