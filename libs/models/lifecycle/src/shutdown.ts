/** @file Finish private service shutdown before the leader releases the silo's resources. */

/** Stop one caller-owned service, waiting for any work that still needs the event store. */
type Close = () => void | Promise<void>;

/** Try each step in order. Report the original failure or all failures after the last step. */
export async function closeServices(operations: readonly Close[]): Promise<void>
{
  const failures: Error[] = [];
  for (const close of operations)
  {
    try
    {
      await close();
    }
    catch (cause)
    {
      if (cause instanceof Error)
        failures.push(cause);
      else
        failures.push(new Error('A private service failed to stop', { cause }));
    }
  }

  const [first] = failures;
  if (!first)
    return;
  if (failures.length === 1)
    throw first;
  throw new AggregateError(failures, 'Multiple private services failed to stop');
}
