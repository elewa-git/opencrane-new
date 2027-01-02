/** @file Give Server routine operations one name for each saved choice and reply. */

/** Name the lifecycle states shown in routine metadata. */
export const RoutineStatus = {
  /** The owner can manage the current schedule. */
  Active: 'active',
  /** Keep the definition while new occurrences are blocked. */
  Paused: 'paused',
  /** The routine has ended and cannot be resumed. */
  Retired: 'retired',
} as const;

/** Describe what a caller may conclude from a routine operation. */
export const RoutineReply = {
  /** The event log confirms the requested change. */
  Confirmed: 'confirmed',
  /** Delivery may have happened and a new attempt could duplicate work. */
  Unconfirmed: 'unknown',
  /** The operation is switched off or replay is in progress. */
  Disabled: 'disabled',
  /** Wait for an existing budget allocation before applying a stop. */
  Pending: 'pending',
  /** No approval change needs to be recorded. */
  Unchanged: 'unchanged',
  /** The expiry is checked but has not yet been appended. */
  Ready: 'ready',
  /** The Computer acknowledged the delivery. */
  Sent: 'sent',
  /** The request or member is not permitted. */
  Refused: 'refused',
  /** A required dependency or current permission could not be verified. */
  Unavailable: 'unavailable',
  /** The projected view changed between pages. */
  Restart: 'restart',
} as const;

/** Describe the saved cause of a pause, stop or finish. */
export const RoutineReason = {
  /** The owner requested the change. */
  OwnerRequested: 'owner_requested',
  /** An administrator requested the change. */
  AdminRequested: 'admin_requested',
  /** The sender cannot confirm whether the turn started. */
  StartUnconfirmed: 'start_unconfirmed',
  /** The credential changed between checking access and release. */
  CredentialChanged: 'credential_changed',
  /** The owner no longer belongs to the organisation. */
  OwnerRemoved: 'owner_removed',
  /** The assigned assistant is no longer active. */
  AssistantInactive: 'assistant_inactive',
  /** The company call and its settlement were verified. */
  CompanyCallConfirmed: 'company_call_confirmed',
  /** The run ended after its budget was stopped. */
  RootStopped: 'root_stopped',
  /** The Computer ended the turn and the budget closed normally. */
  TurnEnded: 'turn_ended',
} as const;

/** Identify who requested the recorded routine change. */
export const RoutineSource = {
  /** The routine owner made the request. */
  Owner: 'owner',
  /** An administrator acted on the routine. */
  Admin: 'admin',
  /** Access to the routine or assistant was lost. */
  Access: 'access',
  /** The tool approval expired or was denied. */
  Approval: 'approval',
  /** The sender could not safely confirm delivery. */
  Delivery: 'delivery',
} as const;

/** Report the final result of an occurrence. */
export const RoutineOutcome = {
  /** The saved result and spending records agree. */
  Succeeded: 'succeeded',
  /** The turn ended in failure. */
  Failed: 'failed',
  /** The run was cancelled. */
  Cancelled: 'cancelled',
  /** A stop prevented a normal finish. */
  Interrupted: 'interrupted',
} as const;

/** Identify the Computer messages used to deliver and interrupt a run. */
export const RoutineFrame = {
  /** Send the admitted turn to the Computer. */
  Start: 'turn',
  /** Ask the connected Computer to interrupt this turn. */
  Stop: 'stop',
  /** The Computer removed private output from its thread. */
  Cleared: 'private_output_cleared',
} as const;

/** Read the result of a settled page or stream lookup. */
export const PromiseState = {
  /** The lookup supplied a result. */
  Fulfilled: 'fulfilled',
  /** The lookup failed and its cause remains available. */
  Rejected: 'rejected',
} as const;

/** Select how much routine access the member must have. */
export const RoutinePermission = {
  /** Read the routine summary without access to its private thread. */
  ReadMetadata: 'read_metadata',
  /** Permit the owner to change a routine they still control. */
  Manage: 'manage',
} as const;

/** Allow ten seconds to inspect saved routine evidence outside an access check. */
export const evidenceTimeoutMs = 10_000;

/** Finish a checked routine append within two seconds. */
export const appendTimeoutMs = 2_000;

/** Identify turn records written by the Computer lifecycle handler. */
export const turnLifecyclePrincipal = 'turn-lifecycle';

/** Allow one minute from the saved trigger to start the turn on the selected Computer. */
export const routineStartWindowMs = 60_000;
