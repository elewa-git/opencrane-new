/** @file Wait for saved changes to become readable while the member stays on the page. */

interface ReadRetry {
  attempts: number;
  delayMs: number;
  shouldRetry: (response: Response) => boolean | Promise<boolean>;
}

/** Repeat only a read the caller permits, within the same cancellation deadline. */
export async function retryRead(read: (signal: AbortSignal) => Promise<Response>,
  caller: AbortSignal | null | undefined, retry: ReadRetry): Promise<Response> {
  const deadline = AbortSignal.timeout(10_000);
  const signal = caller ? AbortSignal.any([caller, deadline]) : deadline;
  for (let attempt = 1; ; attempt += 1) {
    signal.throwIfAborted();
    const response = await read(signal);
    const decision = retry.shouldRetry(response);
    const again = typeof decision === 'boolean' ? decision : await decision;
    signal.throwIfAborted();
    if (!again || attempt === retry.attempts) {
      return response;
    }
    if (!response.bodyUsed) {
      await response.body?.cancel();
    }
    await waitForRead(retry.delayMs, signal);
  }
}

/** Allow a caller that already checks its own revision to wait without a second signal. */
export function waitForRead(delayMs: number, signal?: AbortSignal): Promise<void> {
  return new Promise<void>(schedule);

  /** Wake up early if the person leaves the page. */
  function schedule(resolve: () => void): void {
    const timer = globalThis.setTimeout(finish, delayMs);
    signal?.addEventListener('abort', finish, { once: true });
    if (signal?.aborted) {
      finish();
    }

    /** Release both the timer and listener however the wait ended. */
    function finish(): void {
      globalThis.clearTimeout(timer);
      signal?.removeEventListener('abort', finish);
      resolve();
    }
  }
}
