/** @file Find failed original jobs and record a deliberate cancellation in the queue. */
import type { Db, Query } from '@opencrane/projections/db';

import type { FailedJob, FailedJobDetails, JobIdentity } from './jobs.types.ts';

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

/** Keep retry details and stored output out of subscription upgrade reports. */
async function failedJobs(db: Query): Promise<FailedJob[]> {
  const failed = await db.query<FailedJob>(
    "SELECT id, name, singleton_key AS stream FROM pgboss.job " +
    "WHERE state = 'failed' AND name NOT LIKE '%-dead' ORDER BY name, created_on",
  );
  return failed.rows;
}

export { cancelFailedJob, failedJobs, listFailedJobs };
