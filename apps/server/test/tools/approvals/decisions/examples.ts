/** @file Keep tool approval wire examples independent of the gateway and Server. */

/** Pin the records that connect a saved request to one tool call. */
export const ApprovalEvent = {
  /** Save the exact catalogue the member reviewed. */
  Reviewed: 'mcp.server_reviewed',
  /** Ask the member before forwarding the call. */
  Requested: 'tool.approval_requested',
  /** Consume the approved request once. */
  Used: 'approval.used',
  /** Record the member’s reply. */
  Decided: 'approval.decided',
  /** Invalidate the approval after a change. */
  Cancelled: 'approval.cancelled',
  /** End the waiting period without a decision. */
  Expired: 'approval.expired',
  /** Associate the approved call with its audit record. */
  Recorded: 'decision.recorded',
  /** Save the observed attempt to forward the approved call. */
  Dispatched: 'tool.dispatch_recorded',
} as const;

/** Read the result of a member decision or a saved attempt. */
export const ApprovalState = {
  /** The member can review this call. */
  Requested: 'requested',
  /** Allow a single matching call. */
  Approved: 'approved',
  /** The member chose to refuse it. */
  Rejected: 'rejected',
  /** Show that the decision was negative. */
  Denied: 'denied',
  /** A relevant change invalidated the original request. */
  Cancelled: 'cancelled',
  /** The approval is too old for the call. */
  Expired: 'expired',
  /** The call has no confirmed outcome. */
  Uncertain: 'outcome_unknown',
  /** There is no proof for another attempt. */
  Unknown: 'unknown',
  /** The caller cannot access this request. */
  Refused: 'refused',
  /** The saved records cannot establish a safe answer. */
  Unavailable: 'unavailable',
} as const;

/** Change one condition while trying to use an approval. */
export const RefusalCase = {
  /** Change the reviewed tool. */
  Review: 'changed',
  /** Change the connection profile. */
  Profile: 'profile',
  /** Move on to another turn. */
  OtherTurn: 'turn_changed',
  /** Revoke access to the tool. */
  Revoked: 'revoked',
  /** Lose the acknowledgement of a saved use. */
  NoReceipt: 'lost_ack',
  /** Change access just after consumption. */
  Access: 'fence',
  /** Interrupt the audit write. */
  Audit: 'audit',
  /** Change access just after the audit. */
  AuditAccess: 'audit_fence',
} as const;

/** Distinguish which saved change ended the approval. */
export const Cancellation = {
  /** The reviewed input fields changed. */
  Schema: 'schema_changed',
  /** The policy no longer accepts the request. */
  Policy: 'policy_changed',
  /** The connection profile changed. */
  Profile: 'profile_changed',
  /** The caller stopped the bound turn. */
  Turn: 'turn_stopped',
  /** The bound turn finished. */
  Ended: 'turn_ended',
  /** A later request took over. */
  NextTurn: 'new_turn',
  /** The requester lost access. */
  Access: 'grant_revoked',
  /** A different connection is in use. */
  Connection: 'connection_changed',
  /** The Computer is unavailable. */
  Computer: 'computer_lost',
} as const;

/** Check what the saved attempt actually proves. */
export const DispatchEvidence = {
  /** The gateway has no matching record. */
  Absent: 'missing',
  /** The evidence describes a different approval. */
  OtherApproval: 'wrong_approval',
  /** The evidence describes a different permit. */
  OtherPermit: 'wrong_permit',
  /** The adapter received a reply. */
  AdapterReply: 'adapter_response_received',
  /** The provider sent a reply. */
  Reply: 'response_received',
  /** The adapter lost the response. */
  AdapterUncertain: 'adapter_transport_uncertain',
  /** The transport could not confirm delivery. */
  Uncertain: 'transport_uncertain',
  /** The gateway proved that the call was never sent. */
  NotSent: 'not_dispatched',
  /** The tool returned a response. */
  Sent: 'responded',
} as const;

/** Follow a saved review over a catalogue check and renewal. */
export const ReviewCheck = {
  /** The catalogue still matches the review. */
  Unchanged: 'unchanged',
  /** The catalogue could not be checked. */
  Failed: 'failed',
  /** A tool definition changed. */
  Changed: 'drift',
  /** The catalogue check exceeded the discovery deadline. */
  TimedOut: 'discovery_timeout',
} as const;

/** Remove the requester from a conversation. */
export const participant = 'participant';

/** Intercept the permission check for reading an approval. */
export const permissionRead = 'read';

/** Require built Web assets and Chromium for the browser case. */
export const browserEnabled = '1';

/** Run approval checks against local services within the existing deadline. */
export const approvalTimeoutMs = 40000;

/** Allow Chromium to exercise both desktop and mobile layouts. */
export const browserTimeoutMs = 120000;

/** Move just outside the two-second access window. */
export const expiredAccessMs = 2001;

/** Ask the member before using the published tool. */
export const approvalRequired = 'ask';

/** Permit dispatch of this call only. */
export const allowCall = 'allow';

/** Link the audit reason to successful consumption. */
export const approvalUsed = 'approval_used';

/** Show the member which authorisation the call used. */
export const useDescription = 'Single-use approval consumed';

/** Stop a simulated turn on a model failure. */
export const turnError = 'model_error';

/** Look up access to the reviewed MCP server. */
export const toolRegistry = 'mcp_server';

/** Supply a value that no longer matches its stored digest. */
export const changedReview = 'Changed after storage';

/** Use the original conversation’s saved history. */
export const conversationStream = 'conversation-conversation';

/** Track reads of an unrelated conversation. */
export const otherConversationStream = 'conversation-other-conversation';

/** Simulate evidence for a different permit. */
export const otherPermitId = '22222222-2222-4222-8222-222222222222';

/** Simulate evidence for a different request. */
export const otherApprovalId = 'another-approval';

/** Choose what changed after the gateway proved a call was never sent. */
export const RetryChange = {
  /** Expire the recorded permission. */
  Expiry: 'expiry',
  /** End the turn that requested the call. */
  Turn: 'turn',
  /** Revoke the requester’s tool grant. */
  Grant: 'grant',
} as const;

/** Bind this call and its approval to the same active turn. */
export const turnId = 'turn';

/** Reject reads of unrelated budget history. */
export const budgetStream = 'budget-test';

/** Switch from agent to human control. */
export const operatorControl = 'takeover';

/** Mark a request to stop the active turn. */
export const stopRequested = 'agent.turn_stop_requested';

/** Stop forwarding once the conversation closes. */
export const conversationClosed = 'conversation.closed';

/** Change the active assistant during the conditional write. */
export const settingsChanged = 'assistant.settings_changed';
