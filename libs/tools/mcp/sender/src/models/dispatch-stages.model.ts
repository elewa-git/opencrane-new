/** @file Name the steps of a tool call, so operators can see where a refused call stopped. */

/** Identify the last step attempted without logging tool arguments or credentials. */
export const DispatchStage = {
  /** Record the start of a call before opening the connection to the tool. */
  Start: 'dispatch_start',
  /** Check which personal credential the caller selected. */
  PrepareCredential: 'credential_preparation',
  /** Ask the budget writer to admit the call. */
  AdmitBudget: 'budget_admission',
  /** Check that no policy change took precedence over the call. */
  AdmitTool: 'mcp_admission',
  /** Check the current route and authority immediately before sending. */
  FinalAccess: 'final_access',
  /** Release the selected credential only for this admitted call. */
  ReleaseCredential: 'credential_release',
  /** Save proof that a refused call never reached its destination. */
  RefusalEvidence: 'refusal_evidence',
} as const;

/** Keep refusal logs limited to the private steps above. */
export type DispatchStage = (typeof DispatchStage)[keyof typeof DispatchStage];
