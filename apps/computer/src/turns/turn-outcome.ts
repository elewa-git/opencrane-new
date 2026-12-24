/** @file Translate native completion and failure signals into safe turn outcomes. */

import type { BridgeFailureReason } from '@opencrane/events/bridge-failure-reason';

const outputLimitMessage = 'stream disconnected before completion: '
  + 'Incomplete response returned, reason: max_output_tokens';

/** Distinguish access refusals and output limits without passing through private model text. */
export function nativeTurnFailure(turn: Record<string, unknown>,
  modelRefusal?: 'model_access_refused'): BridgeFailureReason {
  if (modelRefusal) {
    return modelRefusal;
  }
  // This exact marker identifies the pinned Codex response-length failure. Map every other native
  // failure to model_error so provider text stays private; changing this match needs a test with
  // the new Codex version.
  const error = turn['error'];
  if (error && typeof error === 'object' && 'message' in error
    && error.message === outputLimitMessage) {
    return 'model_output_limit';
  }
  return 'model_error';
}

/** Require a terminal notification for the expected native turn. */
export function nativeTurnTermination(turn: Record<string, unknown>, expected: string | undefined) {
  const terminal = ['completed', 'interrupted', 'failed'].includes(String(turn['status']));
  if (expected && turn['id'] === expected && terminal) {
    return 'turn_completed';
  }
  return undefined;
}

/** Log the turn identity and safe failure category without provider details. */
export function logTurnFailure(turnId: string, reason: BridgeFailureReason) {
  // Keep provider text out of logs because errors can include private request details.
  const entry = { level: 'warn', operation: 'computer.turn_failed', turnId, reason };
  process.stderr.write(`${JSON.stringify(entry)}\n`);
}
