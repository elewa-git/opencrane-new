/** @file Pin the upstream protocol, grant checks and dispatch records in gateway tests. */

/** Use wire examples independent of the gateway implementation. */
export const GatewayExample = {
  /** Return the entire tool catalogue in one response. */
  Complete: 'complete',
  /** Let the gateway reuse this response across callers. */
  Public: 'public',
  /** Read the upstream protocol version and capabilities. */
  Discover: 'server/discover',
  /** Forward a call only after confirming access. */
  Call: 'tools/call',
  /** Use the same protocol revision for discovery and dispatch. */
  Protocol: '2026-07-28',
  /** Expect tool arguments as a JSON object. */
  Object: 'object',
  /** Apply the approved catalogue to the running gateway. */
  Live: 'live',
  /** Expect the permission store to have applied this change. */
  Current: 'current',
  /** Leave the permission store behind the saved event. */
  Applying: 'applying',
  /** Check available funds for the saved request. */
  BudgetStage: 'budget_admission',
  /** Save proof that dispatch was refused. */
  ProofStage: 'refusal_evidence',
  /** Require proof that the upstream service responded. */
  Responded: 'responded',
  /** Refuse the call before connecting to the upstream service. */
  Deny: 'deny',
  /** Record that the gateway is about to send the request. */
  Started: 'tool.dispatch_started',
  /** Record that the gateway stopped before sending the request. */
  NotDispatched: 'not_dispatched',
  /** Withdraw the requester from the group that granted access. */
  Membership: 'membership',
  /** Append ordinary chat output during a call. */
  Text: 'text',
  /** Accept the first request for manual permission. */
  Approved: 'approved',
  /** Permit one further attempt when dispatch did not happen. */
  Retry: 'retry',
  /** Read only the log produced while sending MCP requests. */
  Logger: 'mcp-dispatch',
  /** Pause the permission service after dispatch starts. */
  SavedStart: 'saved start',
  /** Interrupt the budget check immediately before dispatch. */
  BudgetAdmission: 'budget admission',
  /** Report loss of the permission check without disclosing its cause. */
  Unavailable: 'decision_unavailable',
  /** Withhold a retry until there is evidence of no dispatch. */
  Uncertain: 'outcome_unknown',
  /** Set money aside for the call. */
  Reserved: 'budget.reserved',
  /** Record approval from the budget writer before dispatch. */
  Admitted: 'budget.call_dispatch_admitted',
  /** Consume a single permit on behalf of its requester. */
  Used: 'approval.used',
  /** Identify a read of the requester’s membership history. */
  Caller: 'member-alice',
  /** Restore one grant after confirming that the request was unsent. */
  RetryRequested: 'approval.retry_requested',
  /** Read the outcome of the send attempt. */
  Observed: 'tool.dispatch_recorded',
  /** Fail before recording the start of dispatch. */
  MissingStart: 'missing start',
  /** Lose the evidence of a stopped request. */
  MissingObservation: 'missing observation',
  /** Lose the reply after saving the start of dispatch. */
  LostStart: 'lost start',
  /** Interrupt a read while checking whether the call was sent. */
  FailedRead: 'failed read',
  /** Report the lack of dispatch evidence without disclosing its cause. */
  MissingEvidence: 'evidence_unavailable',
  /** Read chat history before the final access check. */
  Conversation: 'conversation-conversation',
  /** Report a blocked request without recording tool arguments. */
  Warning: 'MCP dispatch refused',
} as const;
