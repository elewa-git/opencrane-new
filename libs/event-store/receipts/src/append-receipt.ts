/** @file Give writers and callers the same names for confirmed and uncertain event writes. */

/** Tell a caller what the event store can confirm about a command. */
export const AppendStatus = {
  /** The event is saved at the returned sequence, possibly by an earlier attempt. */
  Appended: 'appended',
  /** The checked position no longer allows this write. Check access again before retrying. */
  Conflict: 'conflict',
  /** The caller cannot confirm the result. Keep the command ID for recovery. */
  Unavailable: 'unavailable',
  /** The store refused the event or its identifier. */
  Rejected: 'rejected',
} as const;

/** Explain why the store refused the proposed event. */
export const AppendRefusal = {
  /** The proposed event or its write conditions failed validation. */
  InvalidEvent: 'invalid_event',
  /** The identifier belongs to another command. */
  DuplicateId: 'duplicate_id',
} as const;

/** Describe the evidence available after a retry or a lost acknowledgement. */
export const AppendRecovery = {
  /** The original command already has a matching event. */
  DuplicateSaved: 'duplicate_saved',
  /** The stream has no later records despite the failed condition. */
  Unchanged: 'conditional_rejection_unchanged',
  /** The stream contains later records that the caller must consider. */
  Changed: 'conditional_rejection_changed',
  /** Reading the stream after a failed condition did not finish. */
  Unconfirmed: 'conditional_rejection_unknown',
  /** Communication failed before the store could confirm a result. */
  TransportFailure: 'transport_failure',
} as const;
