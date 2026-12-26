/** @file Keep the saved examples for session preparation independent of production values. */

/** Describe the records and changes shared by preparation, spending and dispatch checks. */
export const SessionExample = {
  /** Pause the schedule before a worker can begin the turn. */
  PauseRun: 'Pause',
  /** Retire the schedule permanently. */
  RetireRun: 'Retire',
  /** Stop only the recorded occurrence. */
  StopRun: 'Stop',
  /** Allow a due occurrence to start. */
  ActiveRun: 'active',
  /** Replace the assistant named in the approval. */
  AssistantField: 'assistantId',
  /** Own the shared assistant used by the worker. */
  BillingGroup: 'billing',
  /** Record that the allowance for a turn can no longer be spent. */
  RootStopped: 'budget.root_stopped',
  /** Remove or change the worker claim. */
  ClaimCase: 'claim',
  /** Move the worker clock past its deadline. */
  ExpiredWorker: 'expiry',
  /** Substitute a record from a different run or silo. */
  ForeignRun: 'foreign',
  /** Grant access to an individual member. */
  Individual: 'member',
  /** Withdraw access to the team that pays for the turn. */
  PayerCase: 'payer',
  /** Remove the requester from the silo. */
  RemovedMember: 'removed',
  /** Identify the worker that prepared this occurrence. */
  WorkerId: 'routine-worker',
  /** Ask the worker to stop the active run. */
  StopRequested: 'routine.run_stop_requested',
  /** Pay for turns started by the Routine. */
  SalesGroup: 'sales',
  /** Identify a team that owns an assistant or grants access. */
  Group: 'team',
  /** Simulate loss of worker ownership. */
  WorkerCase: 'worker',
  /** Revoke an access grant while a run is in progress. */
  LostAuthority: 'Access',
  /** Pause the Routine as an administrator. */
  AdminChange: 'Admin',
  /** Refuse an approval request before its deadline. */
  ApprovalDenied: 'Denied',
  /** Refuse an approval request after its deadline. */
  LateDenial: 'DeniedLate',
  /** Let an approval request expire without a decision. */
  ApprovalExpired: 'Expired',
  /** Let a previously approved request expire. */
  ExpiredApproval: 'ExpiredApproved',
  /** Grant model access directly to an assistant. */
  Assistant: 'assistant',
  /** Read saved charges and allowances for the test silo. */
  BudgetStream: 'budget-test',
  /** Identify a record in event data and tool input schemas. */
  ObjectValue: 'object',
  /** Identify a scheduled Routine in access checks. */
  Routine: 'routine',
  /** Record permission to send the prepared run. */
  ActivationAdmitted: 'routine.run_activation_admitted',
  /** Select the model with a known tariff in this fixture. */
  PricedModel: 'gpt-6.1-sol',
  /** Keep access unchanged while unrelated activity is recorded. */
  NoChanges: 'none',
  /** Replace the chosen Computer after its first selection. */
  ReplacementCase: 'replacement',
  /** Keep the private session separate from ordinary chat. */
  AgentSession: 'agent_session',
  /** Withdraw the owner’s right to manage a Routine. */
  Manage: 'manage',
} as const;
