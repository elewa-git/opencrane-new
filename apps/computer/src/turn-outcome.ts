import type { BridgeFailureReason } from '@opencrane/events/bridge-failure-reason';

const outputLimitMessage = 'stream disconnected before completion: '
  + 'Incomplete response returned, reason: max_output_tokens';

export function nativeTurnFailure(turn: Record<string, unknown>) {
  const error = turn['error'];
  if (error && typeof error === 'object' && 'message' in error
    && error.message === outputLimitMessage) {
    return 'model_output_limit';
  }
  return 'model_error';
}

export function nativeTurnTermination(turn: Record<string, unknown>, expected: string | undefined) {
  const terminal = ['completed', 'interrupted', 'failed'].includes(String(turn['status']));
  if (expected && turn['id'] === expected && terminal) {
    return 'turn_completed';
  }
  return undefined;
}

export function logTurnFailure(turnId: string, reason: BridgeFailureReason) {
  // Keep provider text out of logs because errors can include private request details.
  const entry = { level: 'warn', operation: 'computer.turn_failed', turnId, reason };
  process.stderr.write(`${JSON.stringify(entry)}\n`);
}
