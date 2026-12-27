/** @file Report Memory timings and recognised refusal reasons without logging private facts. */

import { createLogger } from '@opencrane/observability';
import { z } from 'zod';
import { MemoryToolRefusal } from '@opencrane/memory-tools/tool-reply';
import { RefusalReason } from './operations.types.ts';

const logger = createLogger('server-memory');
const maxCauseDepth = 8;
const errorSchema = z.instanceof(Error).optional();

const safeReasons = new Map<string, RefusalReason>([
  ['Authority snapshot expired', RefusalReason.AccessCheckExpired],
  ['Authority changed', RefusalReason.AccessChanged],
  ['Current authority unavailable', RefusalReason.AccessUnavailable],
  ['Memory preparation expired', RefusalReason.PreparationExpired],
  ['Memory turn refused', RefusalReason.TurnMismatch],
  ['Memory thread refused', RefusalReason.ThreadMismatch],
  ['Memory turn ended', RefusalReason.TurnEnded],
  ['Computer control is pending', RefusalReason.ComputerControlPending],
  ['Memory tool policy refused', RefusalReason.ToolPolicyRefused],
  [MemoryToolRefusal.Configuration, RefusalReason.ToolConfigurationRefused],
  ['memory_context_unavailable', RefusalReason.MemoryContextUnavailable],
  ['MCP context unavailable', RefusalReason.McpContextUnavailable],
  ['Initial Memory dependencies unavailable', RefusalReason.DependenciesUnavailable],
  ['Initial Memory start replayed', RefusalReason.StartReplayed],
  ['Initial Memory computer mismatch', RefusalReason.ComputerMismatch],
  ['Event read aborted', RefusalReason.EventReadExpired],
  ['timeout', RefusalReason.OperationTimedOut],
  ['IAM projection behind', RefusalReason.PermissionsPending],
  ['Current authority refused', RefusalReason.AccessRefused],
  ['Memory unavailable', RefusalReason.ProjectionUnavailable],
  ['Memory changed during preview', RefusalReason.MemoryChanged],
  ['Initial Memory load evidence unavailable', RefusalReason.ReleaseContextMissing],
  ['Initial Memory changed during release', RefusalReason.ReleaseAccessChanged],
  ['Initial Memory release expired', RefusalReason.ReleaseAccessExpired],
  ['Initial Memory reference unavailable', RefusalReason.ReleaseReferenceChanged],
  ['Initial Memory consumer refused', RefusalReason.ConsumerRefused],
  ['Initial Memory frame too large', RefusalReason.FrameTooLarge],
  ['Recall delivery bridge unavailable', RefusalReason.RecallBridgeUnavailable],
  ['Memory input changed', RefusalReason.InputChanged],
  ['Memory preparation refused', RefusalReason.PreparationRefused],
  ['Memory preparation missing', RefusalReason.PreparationRefused],
  ['Memory backend changed', RefusalReason.BackendChanged],
  ['Memory context already used or unavailable', RefusalReason.ContextReused],
  ['Memory context refused', RefusalReason.ContextRefused],
  ['Memory context expired', RefusalReason.ContextExpired],
  ['Memory history unavailable', RefusalReason.HistoryUnavailable],
  ['Memory evidence unavailable', RefusalReason.EvidenceUnavailable],
  ['Memory evidence conflict', RefusalReason.EvidenceConflict],
  ['Memory reference unavailable', RefusalReason.ReferenceUnavailable],
  ['Memory changed before delivery', RefusalReason.MemoryChanged],
  ['Memory call already recorded', RefusalReason.CallRepeated],
  ['Memory context changed', RefusalReason.ContextChanged],
  ['Recorded memory grant refused', RefusalReason.RecordedGrantRefused],
]);

/** Use only recognised causes and stop if a dependency gives us a cycle. */
function safeReason(error: Error | undefined): RefusalReason
{
  let reason: RefusalReason = RefusalReason.UnexpectedError;
  let current = error;
  // Bound traversal because a dependency can return errors with circular causes.
  for (let depth = 1; current !== undefined; depth++)
  {
    const known = safeReasons.get(current.message);
    const specific = known !== RefusalReason.MemoryContextUnavailable;
    if (known !== undefined && (specific || reason === RefusalReason.UnexpectedError))
      reason = known;

    // Inspecting an inaccessible cause can throw and replace the original refusal.
    if (depth === maxCauseDepth)
      break;
    const cause = errorSchema.safeParse(current.cause);
    current = cause.success ? cause.data : undefined;
  }
  return reason;
}

/** Report the stage where private input was refused without exposing its contents. */
export function logInitialMemoryRefusal(error: Error | undefined,
  stage: 'prepare' | 'load' | 'release' | 'credentials')
{
  // Log only fixed reasons. Dependency errors can contain facts or credentials.
  const reason = safeReason(error);
  const details = { event: 'memory.initial_refused', stage, reason };
  logger.warn(details, 'Initial personal Memory refused');
}

/** Keep tool failures useful for diagnosis without logging requests or credentials. */
export function logMemoryToolRefusal(error: Error | undefined, stage: 'prepare' | 'execute')
{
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
export function logCompletedMemoryOperation(operation: MemoryOperation, started: number)
{
  const durationMs = Math.round(performance.now() - started);
  const details = { event: 'memory.operation', operation, durationMs, outcome: 'complete' };
  logger.info(details, 'Memory operation finished');
}

/** Measure one operation and preserve its original return value or error. */
export async function measureMemoryOperation<Result>(operation: MemoryOperation,
  work: () => Promise<Result>): Promise<Result>
{
  const started = performance.now();
  try
  {
    const result = await work();
    logCompletedMemoryOperation(operation, started);
    return result;
  }
  catch (error)
  {
    const durationMs = Math.round(performance.now() - started);
    const reason = safeReason(error instanceof Error ? error : undefined);
    const details = { event: 'memory.operation', operation, durationMs,
      outcome: 'refused', reason };
    logger.warn(details, 'Memory operation finished');
    throw error;
  }
}
