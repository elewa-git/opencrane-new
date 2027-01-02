/** @file Describe access changes and saved outcomes during recovery of a side conversation. */

/** Membership records used to restore the test audience between attempts. */
export const TeamEvent = {
  Added: 'team.member_added',
  Removed: 'team.member_removed',
} as const;

/** A change in permissions or availability while Server prepares the side chat. */
export const RecoveryCase = {
  Closed: 'closed',
  Requester: 'requester',
  Assistant: 'assistant',
  PermissionCheck: 'iam',
  Outage: 'outage',
  Applying: 'applying',
  Append: 'append',
} as const;

/** Replies and reasons a client can observe during a failed start. */
export const RecoveryReply = {
  Failed: 'failed',
  Unconfirmed: 'unknown',
  Closed: 'conversation_closed',
  Changed: 'record_changed',
} as const;

/** A saved failure identifies which step needs another attempt. */
export const StoppedAt = {
  Creation: 'create',
  FirstInput: 'first_input',
  Activation: 'activation',
} as const;

/** Service outcomes expected when recovery runs inside the Server process. */
export const RecoveryProcess = {
  Recover: 'recover',
  Fail: 'fail',
  Fulfilled: 'fulfilled',
  Stopped: 'Child recovery stopped; restarting the server',
} as const;

/** A removed or unrelated reader must not learn about the failed request. */
export const Reader = {
  RemovedMember: 'removed member',
  Removed: 'removed',
  Outsider: 'outsider',
  DifferentChat: 'different chat',
  BeforeJoin: 'pre-join',
} as const;

/** Changes to the request after a recovery worker has read its history. */
export const InterruptedBy = {
  PayerRemoved: 'payer removal',
  ParentClosed: 'parent closure',
  LegacyClosure: 'legacy parent closure',
  NewAttempt: 'new attempt',
  BeforeAppend: 'before append',
  DuringRetry: 'during publish retry',
} as const;

/** The two places where Server may find a saved conversation closure. */
export const ClosureStream = {
  History: 'conversation',
  Participation: 'participation',
} as const;

/** Explain why an admitted side conversation needs another attempt. */
export const ChildStartFailure = {
  /** Another charge consumed the available capacity. */
  Capacity: 'capacity',
  /** The decision service did not accept a request. */
  Service: 'service',
  /** The command succeeded but its HTTP reply was lost. */
  Reply: 'reply',
} as const;

/** Keep the competing model charge independent of the production receipt choices. */
export const ChildCharge = {
  /** Charge the competing call before checking that the child can retry. */
  Settled: 'settled',
  /** Supply evidence for exactly one cent. */
  Receipt: 'provider_receipt',
} as const;
