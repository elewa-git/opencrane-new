/** @file Run the signed spending listener on a disposable silo without a Gateway or issuer. */

import { setTimeout as delay } from 'node:timers/promises';

import { memberAuthorisation } from '@opencrane/authz/members';
import { budgetCommandTimeoutMs } from '@opencrane/budgets-commands/transport';
import { connectEventStore } from '@opencrane/event-store/jetstream';
import type { BudgetActor } from '@opencrane/models/budget-actor';
import { createLogger } from '@opencrane/observability';
import type { Db } from '@opencrane/projections/db';
import { connectProjectionDb } from '@opencrane/projections-database/postgres';

import { checkLease } from './command/lease.ts';
import { commandCredentials, commandSettings } from './command/settings.ts';
import { startBudgetCommands } from './commands.ts';
import { runBudget } from './main.ts';

const logger = createLogger('budget-command-process');
const terminate = 'SIGTERM';
const interrupt = 'SIGINT';
const readinessReceipt = 'budget-command-readiness';
const unavailable = 'unavailable';
const leasePollMs = 100;
const standbyWaitMs = 60_000;

/** Hold the same writer lease through startup, all accepted changes and socket shutdown. */
async function serve(signal: AbortSignal, database: Db, events: BudgetActor['store'],
  settings: ReturnType<typeof commandSettings>, keys: Awaited<ReturnType<typeof commandCredentials>>)
{
  const { binding, port } = settings;
  const deadline = events.clock.now() + budgetCommandTimeoutMs;
  await events.head(undefined, deadline);
  const access = memberAuthorisation(binding);
  const permission = await access.checkApplied(readinessReceipt);
  if (permission.status === unavailable)
    throw permission.error;
  if (signal.aborted)
    return;

  /** Never open the socket before the lease and replay have both succeeded. */
  async function lead(locked: Db, actor: BudgetActor)
  {
    await checkLease(locked);
    if (signal.aborted)
      return;
    const options = { actor, binding, locked, identity: keys.identity };
    const listener = await startBudgetCommands(options, port, keys.credentials);
    try {
      const fields = { budgetCommandPort: listener.port };
      logger.info(fields, 'Budget command listener ready');
      while (!signal.aborted) {
        await checkLease(locked);
        await delay(leasePollMs);
      }
    } finally {
      await listener.close();
    }
  }

  const waiting = { signal, timeoutMs: standbyWaitMs };
  await runBudget(database, events, binding.silo, lead, waiting);
}

/** Cancel a waiting standby on shutdown and always close the database and event connections. */
async function run()
{
  const stop = new AbortController();
  let databaseError: Error | undefined;

  /** Wake a standby or allow the current leader to start draining accepted work. */
  function finish()
  {
    stop.abort();
  }

  /** Treat an idle pool failure as a service failure even while waiting for the lock. */
  function lostDatabase(failure: Error)
  {
    databaseError = failure;
    finish();
  }

  process.on(terminate, finish);
  process.on(interrupt, finish);
  try {
    const settings = commandSettings(process.env);
    const keys = await commandCredentials(settings);
    const events = await connectEventStore(settings.nats);
    try {
      const database = connectProjectionDb(settings.database, lostDatabase);
      try {
        await serve(stop.signal, database.db, events.store, settings, keys);
        if (databaseError)
          throw databaseError;
      } finally {
        await database.close();
      }
    } finally {
      await events.close();
    }
  } finally {
    process.off(terminate, finish);
    process.off(interrupt, finish);
  }
}

try {
  await run();
} catch (failure) {
  const errorName = failure instanceof Error ? failure.name : Error.name;
  const details = { errorName };
  logger.error(details, 'Budget command service stopped after a failure');
  process.exitCode = 1;
}
