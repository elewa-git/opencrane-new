/** @file Prepare the private worker manifest under the dispatcher lock without running a reaction. */

import type { HandlerName } from '@opencrane/events/handlers';
import { HandlerRuntime } from '@opencrane/handlers-queue';
import { registerHandler } from '@opencrane/handlers/registration';
import { dispatcherName, prepareDispatcher } from '@opencrane/handlers-dispatcher';
import { createLogger } from '@opencrane/observability';
import { connectProjectionDb } from '@opencrane/projections-database/postgres';
import { dispatcherHandlerNames } from '@opencrane/handlers-selection/dispatcher';

function noReaction(): Promise<void> {
  return Promise.reject(new Error('Startup must not run reactions'));
}
function subscription(name: HandlerName) {
  return registerHandler(name, noReaction);
}

/** Check subscriptions under the live dispatcher lock before starting private services. */
export async function preparePrivateDispatcher(env: Record<string, string>) {
  const logger = createLogger('dev-private-dispatcher');
  function databaseFailed() {
    logger.error('Private dispatcher setup database unavailable');
  }
  const storage = connectProjectionDb(env['DATABASE_URL']!, databaseFailed);
  const names = dispatcherHandlerNames(env);
  const handlers = names.map(subscription);
  const runtime = new HandlerRuntime({ db: storage.db, logger, silo: env['SILO_ID']!, handlers });
  async function prepare() {
    if (!await prepareDispatcher(runtime)) {
      throw new Error('Private handlers require stopped-services upgrade/backfill; do not reset data');
    }
  }
  try {
    await storage.db.lock!(dispatcherName, prepare);
  } catch {
    throw new Error('Private dispatcher setup unavailable; check stopped-services upgrade/backfill');
  } finally {
    await storage.close();
  }
}
