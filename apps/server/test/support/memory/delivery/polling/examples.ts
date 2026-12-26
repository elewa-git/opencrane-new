/** @file Name the independent reports, interruptions and permission outcomes used during polling. */

/** Keep expected Computer reports and polling outcomes independent of the handlers. */
export const PollExample = {
  /** Reach the installed Memory server through Gateway. */
  Hosted: 'hosted',
  /** Save the exact catalogue approved by the administrator. */
  Reviewed: 'mcp.server_reviewed',
  /** Match the private conversation’s original thread. */
  Thread: 'thread-1',
  /** Connect the requester to a single private assistant. */
  PersonalChat: 'agent_session',
  /** Report a successful permission check. */
  Current: 'ok',
  /** Start the native thread for the initial turn. */
  NativeStart: 'turn/start:thread-1',
  /** Stop the initial native thread. */
  Interrupt: 'turn/interrupt:thread-1',
  /** Simulate replacement of the Computer. */
  Generation: 'generation',
  /** Finish the turn before the pending read returns. */
  Terminal: 'terminal',
  /** Close the link to the Computer. */
  Disconnect: 'disconnect',
  /** Ask the Computer to stop the private turn. */
  Stop: 'stop',
  /** Acknowledge erasure of the pending private text. */
  Cleared: 'private_output_cleared',
  /** Finish the active response before the change. */
  Completed: 'completed',
  /** Close the conversation before polling. */
  Closed: 'closed',
  /** Lose the reply after a successful append. */
  Lost: 'lost',
  /** Withdraw a fact after its lifetime ends. */
  Expired: 'expired',
  /** Withdraw a context that no longer has permission. */
  AccessChanged: 'access_changed',
  /** Delay evidence that a grant is current. */
  Lag: 'lag',
  /** Make the permission store temporarily unavailable. */
  Outage: 'outage',
  /** Return a mixture of unavailable and denied permissions. */
  Mixed: 'mixed',
  /** Reject use of the private scope. */
  Denial: 'denial',
  /** Keep a loaded context that still has permission. */
  Unchanged: 'unchanged',
  /** Delay the evidence returned by permission checks. */
  Receipts: 'receipts',
  /** Hold the read of the recorded permissions. */
  History: 'history',
  /** Advance the clock while the check runs. */
  Expiry: 'expiry',
  /** Offer Recall before sending the private input. */
  RecallLoad: 'recall_load',
} as const;

/** Record the time limits used by the connected Computer and the access checks. */
export const PollTiming = {
  /** Keep the read in progress beyond the two-second permission deadline. */
  PastAccessDeadlineMs: 2_100,
  /** Allow the test Computer time to report its next turn or tool response. */
  ReplyTimeoutMs: 10_000,
  /** Limit the time available to read the next page of events. */
  ReadTimeoutMs: 10_000,
  /** Fail a stalled poll that has not returned shortly after its read deadline. */
  StalledReadMs: 12_000,
  /** Allow the stalled-read check to complete its follow-up poll. */
  StalledCaseMs: 15_000,
  /** Give the fact an expiry that the test can reach by advancing its clock. */
  FactLifetimeMs: 30_000,
  /** Keep this turn valid during discovery and renewal. */
  TurnLifetimeMs: 60_000,
  /** Allow the Computer to verify its pass throughout this turn. */
  PassLifetimeMs: 120_000,
  /** Keep the reviewed tool catalogue current over a full turn. */
  CatalogueLifetimeMs: 300_000,
} as const;
