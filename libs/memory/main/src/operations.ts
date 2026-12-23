import { createLogger } from '@opencrane/observability';

const logger = createLogger('server-memory');
type RefusalReason = 'access_check_expired' | 'access_changed' | 'access_unavailable'
  | 'preparation_expired' | 'turn_mismatch' | 'thread_mismatch' | 'turn_ended'
  | 'computer_control_pending' | 'tool_policy_refused' | 'tool_configuration_refused'
  | 'memory_context_unavailable' | 'mcp_context_unavailable' | 'unexpected_error' | 'dependencies_unavailable'
  | 'start_replayed' | 'computer_mismatch' | 'event_read_expired' | 'permissions_pending'
  | 'access_refused' | 'projection_unavailable' | 'memory_changed' | 'operation_timed_out'
  | 'release_context_missing' | 'release_access_changed' | 'release_access_expired'
  | 'release_reference_changed' | 'consumer_refused' | 'frame_too_large'
  | 'recall_bridge_unavailable' | 'input_changed' | 'preparation_refused'
  | 'backend_changed' | 'context_reused' | 'context_refused' | 'context_expired'
  | 'history_unavailable' | 'evidence_unavailable' | 'reference_unavailable'
  | 'call_repeated' | 'context_changed' | 'recorded_grant_refused' | 'evidence_conflict';
const safeReasons = new Map<string, RefusalReason>([
  ['Authority snapshot expired', 'access_check_expired'],
  ['Authority changed', 'access_changed'],
  ['Current authority unavailable', 'access_unavailable'],
  ['Memory preparation expired', 'preparation_expired'],
  ['Memory turn refused', 'turn_mismatch'],
  ['Memory thread refused', 'thread_mismatch'],
  ['Memory turn ended', 'turn_ended'],
  ['Computer control is pending', 'computer_control_pending'],
  ['Memory tool policy refused', 'tool_policy_refused'],
  ['memory_tool_configuration', 'tool_configuration_refused'],
  ['memory_context_unavailable', 'memory_context_unavailable'],
  ['MCP context unavailable', 'mcp_context_unavailable'],
  ['Initial Memory dependencies unavailable', 'dependencies_unavailable'],
  ['Initial Memory start replayed', 'start_replayed'],
  ['Initial Memory computer mismatch', 'computer_mismatch'],
  ['Event read aborted', 'event_read_expired'],
  ['timeout', 'operation_timed_out'],
  ['IAM projection behind', 'permissions_pending'],
  ['Current authority refused', 'access_refused'],
  ['Memory unavailable', 'projection_unavailable'],
  ['Memory changed during preview', 'memory_changed'],
  ['Initial Memory load evidence unavailable', 'release_context_missing'],
  ['Initial Memory changed during release', 'release_access_changed'],
  ['Initial Memory release expired', 'release_access_expired'],
  ['Initial Memory reference unavailable', 'release_reference_changed'],
  ['Initial Memory consumer refused', 'consumer_refused'],
  ['Initial Memory frame too large', 'frame_too_large'],
  ['Recall delivery bridge unavailable', 'recall_bridge_unavailable'],
  ['Memory input changed', 'input_changed'],
  ['Memory preparation refused', 'preparation_refused'],
  ['Memory preparation missing', 'preparation_refused'],
  ['Memory backend changed', 'backend_changed'],
  ['Memory context already used or unavailable', 'context_reused'],
  ['Memory context refused', 'context_refused'],
  ['Memory context expired', 'context_expired'],
  ['Memory history unavailable', 'history_unavailable'],
  ['Memory evidence unavailable', 'evidence_unavailable'],
  ['Memory evidence conflict', 'evidence_conflict'],
  ['Memory reference unavailable', 'reference_unavailable'],
  ['Memory changed before delivery', 'memory_changed'],
  ['Memory call already recorded', 'call_repeated'],
  ['Memory context changed', 'context_changed'],
  ['Recorded memory grant refused', 'recorded_grant_refused'],
]);

/** Use only recognised causes and stop if a dependency gives us a cycle. */
function safeReason(error: unknown): RefusalReason {
  let reason: RefusalReason = 'unexpected_error';
  let current = error;
  // Bound traversal because a dependency can return errors with circular causes.
  for (let index = 0; index < 8 && current instanceof Error; index++) {
    const known = safeReasons.get(current.message);
    if (known !== undefined &&
        (known !== 'memory_context_unavailable' || reason === 'unexpected_error')) {
      reason = known;
    }
    current = current.cause;
  }
  return reason;
}

/** Report the stage where private input was refused without exposing its contents. */
export function logInitialMemoryRefusal(error: unknown,
  stage: 'prepare' | 'load' | 'release' | 'credentials') {
  // Log only fixed reasons. Dependency errors can contain facts or credentials.
  const reason = safeReason(error);
  const details = { event: 'memory.initial_refused', stage, reason };
  logger.warn(details, 'Initial personal Memory refused');
}

/** Keep tool failures useful for diagnosis without logging requests or credentials. */
export function logMemoryToolRefusal(error: unknown, stage: 'prepare' | 'execute') {
  // Share the fixed reason list; never pass error text or request data to the logger.
  const reason = safeReason(error);
  const details = { event: 'memory.tool_refused', stage, reason };
  logger.warn(details, 'Memory tool refused');
}

type MemoryOperation = 'signed_access_check' | 'loaded_dependencies' | 'lineage_confirmation'
  | 'save_command' | 'command_history' | 'write_lock' | 'lock_wait' | 'append'
  | 'initial_prepare' | 'initial_load' | 'initial_release' | 'initial_confirmation'
  | 'initial_permissions' | 'tool_preparation';

/** Record how long a successful operation took without identifying the requester. */
export function logCompletedMemoryOperation(operation: MemoryOperation, started: number) {
  const durationMs = Math.round(performance.now() - started);
  const details = { event: 'memory.operation', operation, durationMs, outcome: 'complete' };
  logger.info(details, 'Memory operation finished');
}

/** Measure one operation and preserve its original return value or error. */
export async function measureMemoryOperation<Result>(operation: MemoryOperation,
  work: () => Promise<Result>): Promise<Result> {
  const started = performance.now();
  try {
    const result = await work();
    logCompletedMemoryOperation(operation, started);
    return result;
  } catch (error) {
    const durationMs = Math.round(performance.now() - started);
    const reason = safeReason(error);
    const details = { event: 'memory.operation', operation, durationMs,
      outcome: 'refused', reason };
    logger.warn(details, 'Memory operation finished');
    throw error;
  }
}
