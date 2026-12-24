/** @file Inspect a failed job or cancel one original through the Ops command. */
import { parseArgs } from 'node:util';
import { createLogger } from '@opencrane/observability';
import type { Db, Query } from '@opencrane/projections/db';
import { connectProjectionDb } from '@opencrane/projections/postgres';

import type { FailedJobDetails, JobIdentity } from './jobs.types.ts';

/** List only failed originals, with the oldest failure first within each queue. */
async function listFailedJobs(db: Query): Promise<FailedJobDetails[]>
{
  const result = await db.query<FailedJobDetails>(
    "SELECT id, name, singleton_key AS stream, retry_count, output FROM pgboss.job " +
    "WHERE state = 'failed' AND name NOT LIKE '%-dead' ORDER BY name, created_on",
  );
  return result.rows;
}

/** Commit a cancellation only if the selected job is still a failed original. */
function cancelFailedJob(db: Db, id: string): Promise<JobIdentity>
{
  /** Cancel one failed original without changing its diagnostic copy. */
  async function cancel(tx: Query) {
    const result = await tx.query<JobIdentity>(
      "UPDATE pgboss.job SET state = 'cancelled', completed_on = now() " +
      "WHERE id = $1 AND state = 'failed' AND name NOT LIKE '%-dead' RETURNING id, name",
      [id],
    );
    if (result.rows.length !== 1) {
      throw new Error('No failed job was found with that id');
    }
    return result.rows[0]!;
  }
  return db.transaction(cancel);
}

/** List lasting failures or deliberately stop retrying one failed original. */
export async function jobsCommand(arguments_: string[]): Promise<void> {
  const options = { cancel: { type: 'string' } } as const;
  const args = parseArgs({ args: arguments_, options });
  const connectionString = process.env['DATABASE_URL'];
  if (!connectionString) {
    throw new Error('DATABASE_URL is required');
  }
  const logger = createLogger('jobs');
  /** Preserve the database error and make the command report a failed exit. */
  function databaseError(error: Error) {
    logger.error({ err: error }, 'Job command database connection failed');
    process.exitCode = 1;
  }
  const database = connectProjectionDb(connectionString, databaseError);
  try {
    const id = args.values.cancel;
    if (id) {
      if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/iu.test(id)) {
        throw new Error('A failed job id must be a UUID');
      }
      const cancelled = await cancelFailedJob(database.db, id);
      console.log(JSON.stringify({ cancelled }));
      return;
    }
    const failedJobs = await listFailedJobs(database.db);
    console.log(JSON.stringify({ failedJobs }));
  } finally {
    await database.close();
  }
}
