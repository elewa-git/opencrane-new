/** @file Name the failures shared by member, admin and worker integration routes. */

/** Identify the public failure without exposing a tool response or parser diagnostics. */
export const IntegrationStatus = {
  /** The request or the current permissions do not allow this operation. */
  Refused: 'refused',
  /** The service could not establish the current result. */
  Unavailable: 'unavailable',
} as const;
