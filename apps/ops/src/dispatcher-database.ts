import { handlerWorkerConcurrency } from '@opencrane/handlers';
import { connectProjectionDb } from '@opencrane/projections';
import { dispatcherHandlerNames } from './dispatcher-handlers.ts';

const dispatcherLockConnections = 1;
const queueOperationConnections = 4;

export function connectDispatcherDb(
  connectionString: string,
  onError: (error: Error) => void,
  env: NodeJS.ProcessEnv,
) {
  const handlers = dispatcherHandlerNames(env);
  const reactionConnections = handlers.length * handlerWorkerConcurrency;
  const heldConnections = reactionConnections + dispatcherLockConnections;
  const reactions = connectProjectionDb(connectionString, onError, heldConnections);
  const queries = connectProjectionDb(connectionString, onError, queueOperationConnections);
  // Keep short queue queries separate from transactions held during outside work.
  // Bound simultaneous SQL without making pollers open a connection for every slot.
  const query = queries.db.query.bind(queries.db);
  const db = { ...reactions.db, query };
  async function close() {
    const results = await Promise.allSettled([reactions.close(), queries.close()]);
    const errors: unknown[] = [];
    for (const result of results) {
      if (result.status === 'rejected') {
        errors.push(result.reason);
      }
    }
    if (errors.length) {
      throw new AggregateError(errors, 'Dispatcher database pools failed to close');
    }
  }
  return { db, close };
}
