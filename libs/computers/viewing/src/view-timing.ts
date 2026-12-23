/** Report how long the operation took and preserve the original failure for its caller. */
export async function timeStage<T>(
  work: () => Promise<T>,
  started: (() => void) | undefined,
  succeeded: (durationMs: number) => void,
  failed: (error: unknown, durationMs: number) => void,
): Promise<T> {
  const startedAt = performance.now();
  started?.();
  try {
    const result = await work();
    succeeded(performance.now() - startedAt);
    return result;
  } catch (error) {
    failed(error, performance.now() - startedAt);
    throw error;
  }
}
