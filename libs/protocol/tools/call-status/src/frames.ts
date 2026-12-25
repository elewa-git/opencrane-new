/** @file Name the Computer and Server messages for a held tool call. */

/** Identify the messages exchanged while a computer waits for a tool decision. */
export const ApprovalFrame = {
  /** A computer is waiting for the outcome of the original request. */
  Waiting: 'approval_waiting',
  /** Server has checked the saved decision and can tell the computer the outcome. */
  Settled: 'approval_settled',
  /** Server asks the original computer whether it still has the call. */
  Read: 'retained_call_read',
  /** The computer replies to one read without sending the tool arguments. */
  Reply: 'retained_call_status',
} as const;

/** Tell the original Computer how Server resolved the held tool request. */
export const ApprovalSettlement = {
  /** Renew the grant and submit the original request once. */
  Approved: 'approved',
  /** The member refused the request. */
  Denied: 'denied',
  /** The member did not decide before the approval expired. */
  Expired: 'expired',
  /** The turn or its permission ended before dispatch. */
  Cancelled: 'cancelled',
  /** A previous attempt might have reached the tool. Never repeat it. */
  OutcomeUnknown: 'outcome_unknown',
  /** Check the retained request after a separately authorised retry. */
  Retry: 'retry',
} as const;
