/** @file Record how long each step of taking a Memory command lock lasts. */
import { createLogger } from '@opencrane/observability';

/** Keep these measurements under their own name in the logs. */
const memoryLockLogger = createLogger('memory-database');

/** Name the steps that can delay a Memory command. */
type MemoryLockStage = 'connection' | 'configure_wait' | 'advisory_lock' | 'configure_work';

/** Log how long a step took, for Memory commands only. */
export function logMemoryLockStep(name: string, stage: MemoryLockStage, started: number) {
  if (!name.startsWith('memory-command:')) {
    return;
  }
  const durationMs = Math.round(performance.now() - started);
  // Keep command names and SQL values out of logs; only these fixed stages are public.
  const record = { event: 'memory.lock_acquisition', stage, durationMs };
  memoryLockLogger.info(record, 'Memory database lock acquisition step finished');
}
