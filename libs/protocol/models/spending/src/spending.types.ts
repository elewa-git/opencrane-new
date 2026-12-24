/** @file Share the budget and charge choices used by Web and the spending contracts. */

/** Identify the budget whose monthly limit is being edited. */
export const BudgetScope = {
  /** Edit the organisation limits and the default paying group. */
  Organisation: 'global',
  /** Set a separate monthly limit for one group. */
  PayingGroup: 'paying_group',
  /** Set a separate monthly limit for one shared assistant. */
  Assistant: 'assistant',
} as const;

/** Limit editor selections to supported budget scopes. */
export type BudgetScope = typeof BudgetScope[keyof typeof BudgetScope];

/** Name the two possible replies to a budget stop lookup. */
export const BudgetStopState = {
  /** This turn has no saved stop details. */
  NotStopped: 'not_stopped',
  /** The reply identifies the limit and the affected work. */
  Stopped: 'stopped',
} as const;

/** Explain the next step for one limit that stopped the work. */
export const BudgetStopRemedy = {
  /** The limit needs an admin to change it. */
  AskAdmin: 'ask_admin',
  /** The next period can also restore available funds. */
  AskAdminOrWait: 'ask_admin_or_wait',
} as const;

/** Describe how far this turn ran before the stop. */
export const BudgetStopExecution = {
  /** The limit prevented the turn from starting. */
  NotStarted: 'not_started',
  /** The turn is still stopping. */
  Stopping: 'stopping',
  /** The turn has ended. */
  Ended: 'ended',
} as const;

/** Distinguish a possible cost from a recorded charge on a stopped turn. */
export const BudgetStopCallState = {
  /** The budget has reserved an amount for the call. */
  Held: 'held',
  /** The call may have reached the provider. */
  PossiblySent: 'possibly_sent',
  /** The final charge is known. */
  Charged: 'charged',
  /** The budget has released the reservation. */
  Released: 'released',
} as const;

/** Identify the current state of the reserved cost of one model call. */
export const EffectState = {
  /** Wait for usage or review missing and conflicting evidence. */
  OutcomeUnknown: 'outcome_unknown',
  /** Wait for the budget to apply a recorded decision. */
  ResolutionPending: 'resolution_pending',
  /** Charge the recorded amount, which can be zero. */
  Settled: 'settled',
  /** Release the reservation for a call that was never sent. */
  Released: 'released',
} as const;

/** Distinguish the two proofs an admin can supply for a disputed call. */
export const EffectEvidenceKind = {
  /** Show the exact cost reported by the provider. */
  ProviderReceipt: 'provider_receipt',
  /** Confirm that the call never reached the provider. */
  DispatchRecord: 'dispatch_record',
} as const;

/** Record the result of an attempt separately from its final cost. */
export const ObservationOutcome = {
  /** The provider reported a successful call. */
  Success: 'success',
  /** Keep the cost observation even when the call failed. */
  Error: 'error',
} as const;

/** Explain why an unresolved call needs attention. */
export const EffectReason = {
  /** The expected final usage did not arrive in time. */
  SettleTimeout: 'settle_timeout',
  /** The computer disappeared before the cost was known. */
  ComputerLost: 'computer_lost',
  /** No price was available for this revision of the model. */
  UnknownTariff: 'unknown_tariff',
  /** The usage record was missing. */
  MissingUsage: 'missing_usage',
  /** The reply was lost during delivery. */
  TransportFailure: 'transport_failure',
} as const;
