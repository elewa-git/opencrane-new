/** @file Report failures from either the browser import or Angular startup. */

/** Report failure even if Angular could not start its error handler. */
export async function _WatchStartup<T>(startup: Promise<T>): Promise<void>
{
  try
  {
    await startup;
  }
  catch (cause)
  {
    if (cause instanceof Error)
    {
      console.error(cause);
      return;
    }
    const failure = new Error('Browser startup failed', { cause });
    console.error(failure);
  }
}
