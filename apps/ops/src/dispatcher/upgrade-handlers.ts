/** @file Preview or apply changes to the saved dispatcher subscriptions from the Ops command. */
import { parseArgs } from 'node:util';

import { connectEventStore } from '@opencrane/event-store/jetstream';
import type { HandlerName } from '@opencrane/events/handlers';
import { dispatcherHandlerNames } from '@opencrane/handlers-selection/dispatcher';
import { HandlerRuntime } from '@opencrane/handlers-queue';
import { registerHandler } from '@opencrane/handlers/registration';
import { upgradeHandlers } from '@opencrane/handlers-dispatcher/upgrade';
import { createLogger } from '@opencrane/observability';
import { connectProjectionDb } from '@opencrane/projections-database/postgres';

import { OperatorCommand, upgradeOptions } from './upgrade-options.ts';

/** Read the operator request before opening a database connection. */
const args = parseArgs({ options: upgradeOptions, allowPositionals: true });
if (args.positionals.length !== 1 || args.positionals[0] !== OperatorCommand.UpgradeHandlers) {
  throw new Error('Usage: npm run ops -- upgrade-handlers ' +
    '[--dry-run | --confirm-writers-stopped]');
}
if (!args.values['dry-run'] && !args.values['confirm-writers-stopped']) {
  throw new Error('Stop event writers, decision services and handler workers, then use ' +
    '--confirm-writers-stopped');
}

/** Reject missing settings before the command uses them. */
function required(name: string): string
{
  const value = process.env[name]?.trim();
  if (!value) {
    throw new Error(`${name} is required`);
  }
  return value;
}

/** Fail if the upgrade tries to perform work reserved for the live dispatcher. */
function noReaction(): Promise<void>
{
  return Promise.reject(new Error('The upgrade command must never run reactions'));
}

/** Describe one enabled reaction without giving the command its implementation. */
function subscription(name: HandlerName)
{
  return registerHandler(name, noReaction);
}

/** Report database failures separately from the preview written to standard output. */
const logger = createLogger(OperatorCommand.UpgradeHandlers);

/** Record a database failure and mark the process unsuccessful. */
function databaseError(error: Error)
{
  logger.error({ err: error }, 'Handler upgrade database connection failed');
  process.exitCode = 1;
}

/** Open the jobs database for this command only. */
const db = connectProjectionDb(required('DATABASE_URL'), databaseError);

/** Use the same subscription list that the installed worker will expect. */
const names = dispatcherHandlerNames(process.env);

/** Build the subscriptions to compare against those in the database. */
const handlers = names.map(subscription);

/** Supply the silo and jobs database to the upgrade procedure. */
const runtime = new HandlerRuntime({ db: db.db, logger, silo: required('SILO_ID'), handlers });
try {
  const events = await connectEventStore();
  try {
    const report = await upgradeHandlers(runtime, events.store, args.values['dry-run']);
    console.log(JSON.stringify({ dryRun: args.values['dry-run'], ...report }));
  } finally {
    await events.close();
  }
} finally {
  await runtime.stop();
  await db.close();
}
