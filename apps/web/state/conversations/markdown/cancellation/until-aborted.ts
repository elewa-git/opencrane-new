/** @file Release a reply that no longer needs a browser operation to finish. */

/** Release the caller even when a browser operation such as copying text must continue. */
export function untilAborted<Result>(
  pending: Promise<Result>, signal: AbortSignal | undefined,
): Promise<Result>
{
  /** Listen until the caller cancels or the browser operation settles. */
  function wait(
    resolve: ((value: Result) => void) | undefined,
    reject: (<Reason>(reason: Reason) => void) | undefined,
  ): void
  {
    /** Detach the caller and its abort reason from the operation still held by the browser. */
    function stopWaiting(): void
    {
      signal?.removeEventListener('abort', cancelled);
      signal = undefined;
      resolve = undefined;
      reject = undefined;
    }

    /** Release the caller immediately and ignore any later result. */
    function cancelled(): void
    {
      const rejectWait = reject;
      stopWaiting();
      rejectWait?.(new Error('Operation cancelled'));
    }

    /** Return a result only while this caller is still waiting. */
    function completed(value: Result): void
    {
      const resolveWait = resolve;
      stopWaiting();
      resolveWait?.(value);
    }

    /** Forward the original rejection unchanged, including values other than errors. */
    function failed<Reason>(reason: Reason): void
    {
      const rejectWait = reject;
      stopWaiting();
      rejectWait?.<Reason>(reason);
    }

    void pending.then(completed, failed);
    if (signal?.aborted)
    {
      cancelled();
    }
    else
    {
      signal?.addEventListener('abort', cancelled);
    }
  }
  return new Promise(wait);
}
