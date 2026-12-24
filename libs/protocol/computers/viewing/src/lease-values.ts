/** @file Share desktop viewing notices, time limits and WebSocket close codes. */

/** Bound the time an old picture can stay visible after access changes. */
export const viewLeaseMs = 1_500;

/** Describe only the permission Web can use when it receives a notice from Server. */
export const ViewLeaseStatus = {
  /** Hide the picture until a new access check supplies a deadline. */
  Paused: 'paused',
  /** Keep showing the picture only while the supplied deadline remains in the future. */
  Valid: 'valid',
} as const;

/** Tell the viewer why Server stopped sending desktop pictures. */
export const ViewCloseCode = {
  /** Access changed or the time allowed for viewing ran out. */
  AccessChanged: 4003,
  /** Server could not check whether the viewer still had access. */
  AccessCheckFailed: 4503,
} as const;
