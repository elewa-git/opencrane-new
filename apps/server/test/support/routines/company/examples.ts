/** @file Supply independent company approval examples for the routine broker tests. */

/** Vary one signed field of the owner's approval while keeping the saved release fixed. */
export const ApprovalField = {
  /** Change the member who requested the call. */
  Owner: 'owner',
  /** Substitute a different private thread. */
  Thread: 'thread',
  /** Replace the reviewed tool catalogue. */
  Schema: 'schema',
  /** Authorise another account. */
  Account: 'account',
  /** Send the tool call to a different origin. */
  Destination: 'destination',
  /** Alter the digest of the submitted arguments. */
  Arguments: 'arguments',
  /** Change the company profile revision. */
  Profile: 'profile',
  /** Change the connection revision. */
  Connection: 'connection',
  /** Attribute spending to a different group. */
  Payer: 'payer',
  /** Use another budget allocation. */
  Root: 'root',
  /** Replay a decision from a different scheduled occurrence. */
  Occurrence: 'occurrence',
} as const;

/** Cover incomplete, refused and repeated uses of one approval request. */
export const ApprovalState = {
  /** Leave the request waiting for the owner. */
  Requested: 'requested',
  /** Record an explicit refusal by the owner. */
  Denied: 'denied',
  /** Save consent without recording its use. */
  Approved: 'approved',
  /** Record the use twice with distinct permit IDs. */
  UsedTwice: 'used_twice',
} as const;

/** None of these members can replace the owner who applied for the call. */
export const ApprovalActor = {
  /** Use an unrelated member. */
  Member: 'other-member',
  /** Try an administrator acting for the owner. */
  Admin: 'admin',
  /** Use the person who became responsible for later runs. */
  Successor: 'successor',
} as const;

/** Pick the tool whose permissions the broker must verify. */
export const CompanyTool = {
  /** Request the original read operation. */
  Read: 'read',
  /** Exercise the extra scope required to make changes. */
  Write: 'write',
} as const;

/** Distinguish an owner's approval from a policy that refuses the operation. */
export const CompanyToolMode = {
  /** Require the owner's recorded consent. */
  Ask: 'ask',
  /** Refuse even a previously approved operation. */
  Block: 'block',
} as const;

/** Identify the saved account and the private conversation that may use it. */
export const BrokerExample = {
  /** Keep the tested connection distinct from a personal selection. */
  Connection: 'installed',
  /** Require a company connection for every approved request. */
  Company: 'company',
  /** Select a personal connection to test the refusal. */
  Personal: 'personal',
  /** Keep the public account ID separate from credential contents. */
  Account: 'company-bot',
  /** Use the original conversation as the owner of the result. */
  Conversation: 'conversation',
  /** Match the private assistant turn that received the result. */
  Turn: 'turn',
  /** Keep the request tied to the selected thread. */
  Thread: 'thread',
  /** Match the assistant on the saved routine. */
  Assistant: 'assistant',
  /** Identify the running Computer for this turn. */
  Computer: 'computer',
  /** Keep the original payer for the model call. */
  Payer: 'payer',
  /** Match the budget allowance issued for this run. */
  Root: 'root',
  /** Require the same tool call in the dispatch and the private result. */
  Call: 'company-call',
  /** Give a changed approval a value that differs from the original. */
  Replacement: 'replacement',
  /** Match the Computer service that recorded the private result. */
  Bridge: 'computer-bridge',
  /** Limit the tool grant to one server. */
  ToolServer: 'mcp_server',
  /** Submit a tool request without asking for credential material. */
  ToolCall: 'tool_call',
  /** Select the member’s personal permission record. */
  Person: 'person',
  /** Address only a tool dispatched through the gateway. */
  Route: 'mcp',
  /** Record the request for the first time. */
  Claim: 'claim',
  /** Read the saved result without issuing a new release. */
  Recover: 'recover',
  /** Enable the organisation's account on this server. */
  Enable: 'enable',
  /** Record the company connection. */
  Save: 'save',
  /** Record the first credential saved for this company profile. */
  Create: 'bearer_create',
  /** Choose the company connection for the owner. */
  Choice: 'choice',
  /** Apply the selected account to the owner's connection. */
  Select: 'select',
  /** Identify the owner of a saved tool grant. */
  Member: 'member',
  /** Record a tool result from the assistant that made the request. */
  Agent: 'agent',
  /** End the owner's access to this tool server. */
  GrantRevoked: 'grant.revoked',
  /** Match the initial OpenID scope recorded alongside the tool scopes. */
  Identity: 'openid',
  /** Use the same number of hexadecimal characters as a real SHA-256 digest. */
  DigestLength: 64,
  /** Keep the budget history separate from the approval and decision streams. */
  Budget: 'budget-test',
  /** Refuse a release after the owner loses one of their permissions. */
  Revoked: 'Access changed',
} as const;

/** Compare saved approval and dispatch states with independent wire examples. */
export const BrokerResult = {
  /** Require a confirmed decision using the owner's approval. */
  Allow: 'allow',
  /** Refuse an Allow decision with no link to an approval. */
  Policy: 'policy_allow',
  /** Identify the approval consumed by this call. */
  Approval: 'approval_used',
  /** Save an explicit refusal on the decision. */
  Rejected: 'rejected',
  /** Keep an unchanged tool catalogue current. */
  Unchanged: 'unchanged',
  /** Confirm the provider verified the company account. */
  Verified: 'verified',
  /** Return only a safe refusal when the company request cannot be proved. */
  Refused: 'Release unavailable',
  /** Preserve uncertainty after a lost reply. */
  Unavailable: 'unavailable',
  /** Count completed calls when two workers race. */
  Fulfilled: 'fulfilled',
  /** Record receipt of a tool response. */
  Responded: 'responded',
  /** Identify the evidence supplied by the adapter. */
  Response: 'response_received',
  /** Report the successful tool call inside the private turn. */
  Completed: 'completed',
} as const;

/** Preserve the original lifetimes for the company fixtures and their short access checks. */
export const BrokerTime = {
  /** Allow enough time to start the local services. */
  SetupMs: 120_000,
  /** Read the request and account history before the deadline. */
  HistoryMs: 10_000,
  /** Keep the approval open only until its stated expiry. */
  ApprovalMs: 900_000,
  /** Bind the credential to one short call. */
  ReleaseMs: 30_000,
  /** Require recent evidence of the company account. */
  VerificationMs: 120_000,
  /** Finish saving an activation before this allowance expires. */
  ActivationMs: 60_000,
  /** Accept an unchanged catalogue until the next review. */
  CatalogueMs: 300_000,
} as const;
