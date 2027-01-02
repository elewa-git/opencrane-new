/** @file Keep browser connection limits and close codes consistent across live subscriptions. */

/** Bound each browser's outgoing queue before accepting or sending another message. */
export const maximumQueuedBytes = 64 * 1024;

/** Convert expiry times in session cookies to the milliseconds used by the system clock. */
export const millisecondsPerSecond = 1_000;

/** Check the connection every fifteen seconds unless the installation overrides the interval. */
export const defaultHeartbeatIntervalMs = 15_000;

/** Tell the browser why Server has ended its connection. */
export const SocketClose = {
  /** Stop a subscription when the session or request no longer permits it. */
  Refused: 1008,
  /** Report a failed feed or connection without returning the internal error. */
  Failure: 1011,
  /** Allow the browser to try again when a limit or temporary failure stops delivery. */
  RetryLater: 1013,
} as const;

/** Report an unavailable directory without revealing which read or access check failed. */
export const membersUnavailable = 'members unavailable';
