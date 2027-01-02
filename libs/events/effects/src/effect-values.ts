/** @file Share the recorded outcome, reasons for uncertainty and accepted evidence with reviewers. */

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

/** Name the final outcomes available when a person decides an uncertain charge. */
export const EffectResolution = {
  /** Charge the recorded amount, which can be zero. */
  Settled: 'settled',
  /** Release the reservation for a call that was never sent. */
  Released: 'released',
} as const;

/** Name what the gateway can say about a request that produced no usage. */
export const GatewayRefusalOutcome = {
  /** The gateway refused the request. */
  Error: ObservationOutcome.Error,
  /** Nothing shows whether the request ran. */
  Unknown: 'unknown',
} as const;

/** Explain why the gateway recorded a request that produced no usage. */
export const GatewayRefusalReason = {
  /** The computer's token was not accepted. */
  TokenRefused: 'jwt_failed',
  /** The gateway refused to send the request. */
  DispatchDenied: 'dispatch_denied',
  /** The request was accepted but left no evidence of what happened. */
  ObservationMissing: 'observation_missing',
} as const;
