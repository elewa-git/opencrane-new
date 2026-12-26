import { createLogger } from '@opencrane/observability';

const logger = createLogger('models-memory');
type Step = 'catalogue_history' | 'policy_history' | 'grant_history' | 'scope_history'
  | 'access_history' | 'loaded_confirmation';

/** Record the outcome and duration even when a check fails. */
export async function measureMemoryStep<Result>(step: Step,
  work: () => Promise<Result>): Promise<Result> {
  const started = performance.now();
  let outcome = 'refused';
  try {
    const result = await work();
    outcome = 'complete';
    return result;
  } finally {
    const durationMs = Math.round(performance.now() - started);
    const details = { event: 'memory.preparation_step', step, durationMs, outcome };
    logger.info(details, 'Memory preparation step finished');
  }
}
/** Report the kind of access check without logging the stream identifier. */
export function memoryHistoryStep(subject: string): Step {
  if (subject.startsWith('grant-')) {
    return 'grant_history';
  }
  if (subject.startsWith('scope-')) {
    return 'scope_history';
  }
  if (subject.startsWith('mcp-')) {
    return 'policy_history';
  }
  return 'access_history';
}
