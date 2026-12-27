/** @file Name the stages of a Computer takeover that saved records can confirm. */

/** Describe how much of a Computer takeover the saved records have confirmed. */
export const ComputerControlPhase = {
  /** The member asked to take control. The bridge must first stop accepting work. */
  Requested: 'requested',
  /** The supervisor accepted the request. Work may still be active. */
  Pausing: 'pausing',
  /** The supervisor confirmed that the affected turns and desktop are idle. */
  Paused: 'paused',
  /** The pause deadline passed without the required confirmation. */
  Failed: 'failed',
  /** A single writer may send input for the approved lease. */
  Started: 'started',
  /** The same writer received another interval within the original lease. */
  Renewed: 'renewed',
  /** The member requested return of the desktop to the assistant. */
  Returning: 'returning',
  /** The proxy confirmed closure of the writer session. */
  Ended: 'ended',
  /** The proxy has yet to confirm closure. Keep new work paused. */
  ClosureUnknown: 'closure_unknown',
  /** The saved records cannot prove a valid transition. Grant no new access. */
  Unverified: 'unverified',
} as const;

/** Accept only the stages named in `ComputerControlPhase`. */
export type ControlPhase = typeof ComputerControlPhase[keyof typeof ComputerControlPhase];
