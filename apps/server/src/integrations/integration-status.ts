/** @file Name the failures shared by member, admin and worker integration routes. */

/** Identify the public failure without exposing a tool response or parser diagnostics. */
export const IntegrationStatus = {
  /** The request or the current permissions do not allow this operation. */
  Refused: 'refused',
  /** The original reference has no result that this caller can see. */
  Unknown: 'unknown',
  /** The list changed during paging. Start with a fresh first page. */
  Restart: 'restart',
  /** The service could not establish the current result. */
  Unavailable: 'unavailable',
} as const;
