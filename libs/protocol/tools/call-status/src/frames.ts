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
