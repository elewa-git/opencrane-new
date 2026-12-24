/** @file Let the participant reply and Server use the same retry choices. */

/** Describe what the saved attempts and the original computer establish about a retry. */
export const CallRetry = {
  /** Enough evidence exists to request another decision. */
  Eligible: 'eligible',
  /** Missing or conflicting evidence means that retrying could repeat an action. */
  Unknown: 'unknown',
  /** The original approval or turn can no longer accept a retry. */
  Ended: 'ended',
} as const;
