/** @file Measure desktop operations while keeping rejected values with their caller. */
/** Report how long the operation took and preserve the original failure for its caller. */
export async function timeStage<T>(
  work: () => Promise<T>,
  started: (() => void) | undefined,
  succeeded: (durationMs: number) => void,
  failed: (error: Error | undefined, durationMs: number) => void,
): Promise<T>
{
  const startedAt = performance.now();
  started?.();
  try {
    const result = await work();
    succeeded(performance.now() - startedAt);
    return result;
  } catch (error) {
    const elapsedMs = performance.now() - startedAt;
    const failure = error instanceof Error ? error : undefined;
    failed(failure, elapsedMs);
    throw error;
  }
}
