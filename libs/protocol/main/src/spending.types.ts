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
