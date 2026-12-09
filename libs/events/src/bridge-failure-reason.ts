export const turnFailureReasons = [
  'restricted_tool_refused', 'stop_interrupted',
  'model_error', 'model_output_limit', 'model_access_refused', 'bridge_restarted',
] as const;

export type BridgeFailureReason = (typeof turnFailureReasons)[number]
  | 'unsupported_native_consent';

const allowedReasons = new Set<string>([...turnFailureReasons, 'unsupported_native_consent']);

export function isBridgeFailureReason(value: unknown): value is BridgeFailureReason {
  return typeof value === 'string' && allowedReasons.has(value);
}
