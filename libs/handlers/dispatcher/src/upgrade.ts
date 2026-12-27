/** @file Check the dispatcher checkpoint and change subscriptions while workers are stopped. */

import { failedJobSummaries } from '@opencrane/handlers-jobs';
import type { FailedJob } from '@opencrane/handlers-jobs/types';
import { projectionLockKey, type Db, type Query } from "@opencrane/projections/db";
import type { EventSource } from "@opencrane/projections/models/event-source";
import { subscriptionChanges } from '@opencrane/handlers-subscriptions/changes';
import type {
  DispatcherState, UpgradeProgress, UpgradeReport, UpgradeScan,
} from './dispatcher.types.ts';
import { scanUpgrade, requireOnlySession } from "./upgrade-scan.ts";
import { dispatcherName } from './dispatcher.ts';
import { HandlerRuntime } from "@opencrane/handlers-queue";
import { checkHandlers } from '@opencrane/handlers-subscriptions/registration';

/** Check the lock taken by the live worker, including workers started before this release. */
const dispatcherLock = projectionLockKey(dispatcherName);

/** Report a running worker before checking for other open database sessions. */
const dispatcherRunning = 'The dispatcher is running; stop it before upgrading handlers';

/** Keep two upgrade commands from applying the same scan concurrently. */
const upgradeLock = 'handler-upgrade';

/** Refuse a checkpoint outside the available event history. */
async function checkedSequence(source: EventSource, row: DispatcherState): Promise<number> {
  const sequence = Number(row.sequence);
  const head = await source.head();
  if (!Number.isSafeInteger(sequence) || sequence < 0 || sequence > head) {
    throw new Error("Dispatcher checkpoint is outside EVENTS history");
  }
  return sequence;
}

/** Probe the live worker's lock for the duration of this transaction only. */
async function requireStoppedDispatcher(tx: Query): Promise<void> {
  const result = await tx.query<{ acquired: boolean }>(
    "SELECT pg_try_advisory_xact_lock(hashtextextended($1, 0)) AS acquired",
    [dispatcherLock],
  );
  if (!result.rows[0]?.acquired) {
    throw new Error(dispatcherRunning);
  }
}

/**
 * Block a subscription upgrade while work can still run.
 * On resume, skip jobs held by the upgrade.
 */
async function unfinishedJobs(db: Query, resuming: boolean): Promise<FailedJob[]> {
  let sql = "SELECT id FROM pgboss.job WHERE name NOT LIKE '%-dead' " +
    "AND state IN ('created', 'retry', 'active')";
  if (resuming) {
    sql += " AND start_after <> 'infinity'";
  }
  const pending = await db.query(sql + ' LIMIT 1');
  if (pending.rows.length) {
    throw new Error('There are unfinished handler jobs; drain them before upgrading subscriptions');
  }
  return failedJobSummaries(db);
}

/** Find an interrupted upgrade so it can resume. Older installations have no such table. */
async function progressRow(db: Query): Promise<UpgradeProgress | undefined> {
  const table = await db.query<{ name: string | null }>(
    "SELECT to_regclass('handler_upgrade')::text AS name",
  );
  if (!table.rows[0]?.name) {
    return undefined;
  }
  const result = await db.query<UpgradeProgress>('SELECT * FROM handler_upgrade WHERE id = 1');
  return result.rows[0];
}

/** Bind the proposed subscriptions to the installed manifest and its last event. */
async function inspect(runtime: HandlerRuntime, source: EventSource): Promise<UpgradeScan>
{
  const { db, silo, handlers } = runtime.options;
  const state = await db.query<DispatcherState>(
    'SELECT silo, manifest, sequence FROM handler_dispatcher WHERE id = 1',
  );
  const row = state.rows[0];
  if (!row || row.silo !== silo) {
    throw new Error('Dispatcher state missing or silo mismatch');
  }
  const manifest = checkHandlers(handlers);
  const sequence = await checkedSequence(source, row);
  const progress = await progressRow(db);
  if (progress && (progress.manifest !== manifest ||
      progress.previous !== row.manifest || Number(progress.target) !== sequence)) {
    throw new Error('An unfinished upgrade uses different subscriptions; resume it with the same code');
  }
  const changes = subscriptionChanges(row.manifest, manifest);
  return { previous: row.manifest, target: sequence, manifest, changes, progress };
}

/** Take the dispatcher lock before checking or changing subscriptions in this session. */
async function upgradeLocked(runtime: HandlerRuntime, source: EventSource, db: Db) {
  const lock = await db.query<{ acquired: boolean }>(
    'SELECT pg_try_advisory_lock(hashtextextended($1, 0)) AS acquired',
    [dispatcherLock],
  );
  if (!lock.rows[0]?.acquired) {
    throw new Error(dispatcherRunning);
  }
  const options = { ...runtime.options, db };
  const local = new HandlerRuntime(options);
  try {
    await requireOnlySession(db);
    const state = await inspect(local, source);
    if (state.previous === state.manifest) {
      return { manifestChanged: false, plan: [], failedJobs: await failedJobSummaries(db) };
    }
    const failures = await unfinishedJobs(db, Boolean(state.progress));
    await local.start();
    const plan = await scanUpgrade(local, source, state, false);
    /**
     * Release the held jobs and switch to the new subscriptions together, so workers never see
     * half an upgrade.
     */
    async function finish(tx: Query) {
      await requireOnlySession(tx);
      await tx.query("UPDATE pgboss.job SET start_after = now() WHERE start_after = 'infinity'");
      await tx.query('UPDATE handler_dispatcher SET manifest = $1 WHERE id = 1', [state.manifest]);
      await tx.query('DELETE FROM handler_upgrade WHERE id = 1');
    }
    await db.transaction(finish);
    return { manifestChanged: true, plan, failedJobs: failures };
  } finally {
    await local.stop();
    await db.query('SELECT pg_advisory_unlock(hashtextextended($1, 0))',
      [dispatcherLock]);
  }
}

/** Save scan progress with each batch of jobs; publish the manifest only after the scan finishes. */
export async function upgradeHandlers(
  runtime: HandlerRuntime,
  source: EventSource,
  dryRun = false,
): Promise<UpgradeReport> {
  const { db } = runtime.options;
  if (dryRun) {
    const state = await inspect(runtime, source);
    if (state.previous === state.manifest) {
      return { manifestChanged: false, plan: [], failedJobs: await failedJobSummaries(db) };
    }
    const failures = await unfinishedJobs(db, Boolean(state.progress));
    const plan = await scanUpgrade(runtime, source, state, true);
    return { manifestChanged: true, plan, failedJobs: failures };
  }
  // Check the old dispatcher lock before reporting its other database connections.
  await db.transaction(requireStoppedDispatcher);
  if (!db.lock) {
    throw new Error('Handler upgrade requires a database lock');
  }
  /** Keep every database step of the upgrade on the connection that holds the lock. */
  async function run(locked: Db) {
    return upgradeLocked(runtime, source, locked);
  }
  return db.lock(upgradeLock, run);
}
