/** @file Name the saved connection changes used in dispatcher tests. */

/** Keep example event names independent of the registry that reads them. */
export const ConnectionRecord = {
  /** Save a personal connection after the credential is ready. */
  Created: 'connection.created',
  /** Ask the worker to remove an existing connection. */
  Revoked: 'connection.revoked',
  /** Expire an unfinished operation before removing its credentials. */
  Closed: 'connection.operation_closed',
} as const;
