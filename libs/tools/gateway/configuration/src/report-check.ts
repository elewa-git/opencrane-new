/** @file Report a failed gateway check without losing the original rejection. */

/** Keep the cause when a client rejects a check without an Error object. */
export async function checkAndReport(
  check: () => Promise<void | void[]>,
  onError: (error: Error) => void,
  unavailable: string,
)
{
  try
  {
    await check();
  }
  catch (cause)
  {
    if (cause instanceof Error)
      onError(cause);
    else
      onError(new Error(unavailable, { cause }));
  }
}
