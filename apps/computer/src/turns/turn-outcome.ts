/** @file Translate native completion and failure signals into safe turn outcomes. */

import { BridgeFailure } from '@opencrane/events-conversations-reports/failure-reasons';
import type { BridgeFailureReason } from '@opencrane/events-conversations-reports/types';
import { nativeTurnCompleted } from '@opencrane/events-conversations-turns/fields';
import { CodexTurnStatus } from '../codex/notifications/methods.ts';
import type { JsonObject } from '../json/message.types.ts';

const turnFailureLogName = 'computer.turn_failed';
const terminalStates = new Set<string>(Object.values(CodexTurnStatus));
const outputLimitMessage = 'stream disconnected before completion: '
  + 'Incomplete response returned, reason: max_output_tokens';

/** Distinguish access refusals and output limits without passing through private model text. */
export function nativeTurnFailure(turn: JsonObject,
  modelRefusal?: typeof BridgeFailure.Access): BridgeFailureReason
{
  if (modelRefusal) {
    return modelRefusal;
  }
  // This exact marker identifies the pinned Codex response-length failure. Map every other native
  // failure to model_error so provider text stays private; changing this match needs a test with
  // the new Codex version.
  const error = turn['error'];
  if (error && typeof error === 'object' && 'message' in error
    && error['message'] === outputLimitMessage) {
    return BridgeFailure.OutputLimit;
  }
  return BridgeFailure.Model;
}

/** Require a terminal notification for the expected native turn. */
export function nativeTurnTermination(
  turn: JsonObject,
  expected: string | undefined,
): typeof nativeTurnCompleted | undefined
{
  const status = turn['status'];
  const terminal = typeof status === 'string' && terminalStates.has(status);
  if (expected && turn['id'] === expected && terminal) {
    return nativeTurnCompleted;
  }
  return undefined;
}

/** Log the turn identity and safe failure category without provider details. */
export function logTurnFailure(turnId: string, reason: BridgeFailureReason)
{
  // Keep provider text out of logs because errors can include private request details.
  const entry = { level: 'warn', operation: turnFailureLogName, turnId, reason };
  process.stderr.write(`${JSON.stringify(entry)}\n`);
}
