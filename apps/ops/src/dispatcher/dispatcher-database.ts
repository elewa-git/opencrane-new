/** @file Reserve separate connections for dispatcher transactions and short queue queries. */
import { dispatcherHandlerNames } from '@opencrane/handlers-selection/dispatcher';
import { handlerWorkerConcurrency } from '@opencrane/handlers/queue';
import { connectProjectionDb } from '@opencrane/projections-database/postgres';

/** Keep one connection for the lock that prevents competing dispatchers. */
const dispatcherLockConnections = 1;

/** Bound the short queue queries independently of the number of reactions. */
const queueOperationConnections = 4;

/** Preserve a pool's own error or keep the original driver response as its cause. */
async function closePool(pool: ReturnType<typeof connectProjectionDb>): Promise<Error | undefined>
{
  try
  {
    await pool.close();
    return undefined;
  }
  catch (cause)
  {
    if (cause instanceof Error)
      return cause;
    return new Error('Dispatcher pool failed to close', { cause });
  }
}

/** Size the reaction pool from the enabled subscriptions and give the caller both pools to close. */
export function connectDispatcherDb(
  connectionString: string,
  onError: (error: Error) => void,
  env: NodeJS.ProcessEnv,
)
{
  const handlers = dispatcherHandlerNames(env);
  const reactionConnections = handlers.length * handlerWorkerConcurrency;
  const heldConnections = reactionConnections + dispatcherLockConnections;
  const reactions = connectProjectionDb(connectionString, onError, heldConnections);
  const queries = connectProjectionDb(connectionString, onError, queueOperationConnections);
  // Keep short queue queries separate from transactions held during outside work.
  // Bound simultaneous SQL without making pollers open a connection for every slot.
  const query = queries.db.query.bind(queries.db);
  const db = { ...reactions.db, query };

  /** Wait for both pools to close and report every failure in pool order. */
  async function close()
  {
    const results = await Promise.all([closePool(reactions), closePool(queries)]);
    const errors: Error[] = [];
    for (const failure of results)
    {
      if (failure)
        errors.push(failure);
    }
    if (errors.length) {
      throw new AggregateError(errors, 'Dispatcher database pools failed to close');
    }
  }
  return { db, close };
}
