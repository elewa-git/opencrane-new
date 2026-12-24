/** @file Share the two viewing notices and the time limit on a desktop picture. */

/** Bound the time an old picture can stay visible after access changes. */
export const viewLeaseMs = 1_500;

/** Describe only the permission Web can use when it receives a notice from Server. */
export const ViewLeaseStatus = {
  /** Hide the picture until a new access check supplies a deadline. */
  Paused: 'paused',
  /** Keep showing the picture only while the supplied deadline remains in the future. */
  Valid: 'valid',
} as const;
