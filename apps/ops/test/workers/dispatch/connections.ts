/** @file Name the saved connection changes used in dispatcher tests. */

/** Keep example event names independent of the registry that reads them. */
export const ConnectionRecord = {
  /** Expire an unfinished operation before removing its credentials. */
  Closed: 'connection.operation_closed',
} as const;
