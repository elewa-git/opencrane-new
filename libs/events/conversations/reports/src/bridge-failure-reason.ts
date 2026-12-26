/** @file Keep private error text out of the failure reasons shared by Computer and Server. */

/** Reasons a Computer can give when it cannot finish a turn or answer a consent request. */
export const BridgeFailure = {
  /** A private session tried to use a tool it cannot run. */
  RestrictedTool: 'restricted_tool_refused',
  /** The requested stop interrupted work already in progress. */
  Stopped: 'stop_interrupted',
  /** Report a model failure without revealing upstream text. */
  Model: 'model_error',
  /** The provider ended the response at the output limit. */
  OutputLimit: 'model_output_limit',
  /** The model access check refused the request. */
  Access: 'model_access_refused',
  /** The old bridge exited before it could report a final result. */
  Restarted: 'bridge_restarted',
  /** The bridge cannot safely answer a native consent prompt. */
  Consent: 'unsupported_native_consent',
} as const;

/** Only turn failures belong in the turn report schema. Consent has its own report. */
export const turnFailureReasons = [
  BridgeFailure.RestrictedTool, BridgeFailure.Stopped,
  BridgeFailure.Model, BridgeFailure.OutputLimit, BridgeFailure.Access, BridgeFailure.Restarted,
] as const;

/** A reason safe to store in the journal and send to Server. */
export type BridgeFailureReason = (typeof BridgeFailure)[keyof typeof BridgeFailure];

const allowedReasons = new Set<string>(Object.values(BridgeFailure));

/** Accept only the public reasons, including consent refusals during journal replay. */
export function isBridgeFailureReason<Value>(value: Value): value is Value & BridgeFailureReason
{
  return typeof value === 'string' && allowedReasons.has(value);
}
