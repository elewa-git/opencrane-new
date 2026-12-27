/** @file Measure permission and history checks without recording stream names. */

import { createLogger } from '@opencrane/observability';

import { MemoryOutcome, MemoryStep } from './measurements.types.ts';

const logger = createLogger('models-memory');
const grantPrefix = 'grant-';
const scopePrefix = 'scope-';
const serverPrefix = 'mcp-';

/** Record the outcome and duration even when a check fails. */
export async function measureMemoryStep<Result>(step: MemoryStep,
  work: () => Promise<Result>): Promise<Result>
{
  const started = performance.now();
  let outcome: MemoryOutcome = MemoryOutcome.Refused;
  try
  {
    const result = await work();
    outcome = MemoryOutcome.Complete;
    return result;
  }
  finally
  {
    const durationMs = Math.round(performance.now() - started);
    const details = { event: 'memory.preparation_step', step, durationMs, outcome };
    logger.info(details, 'Memory preparation step finished');
  }
}

/** Report the kind of access check without logging the stream identifier. */
export function memoryHistoryStep(subject: string): MemoryStep
{
  if (subject.startsWith(grantPrefix))
  {
    return MemoryStep.GrantHistory;
  }
  if (subject.startsWith(scopePrefix))
  {
    return MemoryStep.ScopeHistory;
  }
  if (subject.startsWith(serverPrefix))
  {
    return MemoryStep.PolicyHistory;
  }
  return MemoryStep.AccessHistory;
}
