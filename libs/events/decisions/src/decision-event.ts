/** @file Identify permission decisions and tool dispatches in the silo log. */
/** These rows come from the decision stream even when a member sees them in chat. */
export const DecisionEventType = {
  /** Keep the outcome checked before an assistant can proceed. */
  Recorded: 'decision.recorded',
  /** Mark a used permit before the gateway sends the call. This does not prove delivery. */
  ToolDispatchStarted: 'tool.dispatch_started',
  /** Identify the saved outcome of a tool dispatch. */
  ToolDispatchRecorded: 'tool.dispatch_recorded',
} as const;

/** Identify the kind of protected action that the caller requested. */
export const DecisionRoute = {
  /** Check an assistant request to a model provider. */
  Model: 'model',
  /** Check an agent's call to a tool, including a Memory read. */
  Mcp: 'mcp',
  /** Check a request for a connection to an outside site. */
  Egress: 'egress',
} as const;

/** Keep a pending human decision distinct from permission to send the call. */
export const DecisionOutcome = {
  /** Permit the checked request while the other access conditions remain true. */
  Allow: 'allow',
  /** Wait for an authorised person to decide. */
  Ask: 'ask',
  /** Refuse the request. */
  Deny: 'deny',
} as const;

/** Tell a chat participant that the available allowance could not cover the model request. */
export const budgetExhausted = 'budget_exhausted';

/** Record why the gateway must wait for a person to approve a tool call. */
export const approvalRequired = 'approval_required';

/** Confirm that the agent consumed the single-use approval for this tool request. */
export const approvalUsed = 'approval_used';

/** Refuse a request that does not match the approval held for this call. */
export const approvalMismatch = 'approval_mismatch';
