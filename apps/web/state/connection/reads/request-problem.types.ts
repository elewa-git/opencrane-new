/** @file Give the browser safe names for request failures that may include private details. */

/** Report the failure without logging response bodies, connection names or validation inputs. */
export const RequestProblem = {
  /** The reply was not JSON. */
  InvalidJson: 'invalid_json',
  /** The request failed before its result could be confirmed. */
  RequestFailed: 'request_failed',
  /** The browser could not reach the service. */
  Network: 'network',
  /** The reply did not match the expected contract. */
  Validation: 'validation',
  /** The caller has no more specific category for this failure. */
  Unexpected: 'unexpected',
} as const;
