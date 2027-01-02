/** @file Find failed original jobs and record a deliberate cancellation in the queue. */
import type { Db, Query } from '@opencrane/projections/db';

import type { FailedJob, FailedJobDetails, JobIdentity } from './jobs.types.ts';

/** Match only originals that still need attention, including during a cancellation. */
const failedOriginal = "state = 'failed' AND name NOT LIKE '%-dead'";

/** Identify the job and the stream whose later work it may block. */
const summaryFields = 'SELECT id, name, singleton_key AS stream';

/** Keep both reports in queue order, oldest job first within each queue. */
const orderedFailures = ` FROM pgboss.job WHERE ${failedOriginal} ORDER BY name, created_on`;

/** List each original with the failure output requested by the operator. */
export async function listFailedJobs(db: Query): Promise<FailedJobDetails[]>
{
  const statement = summaryFields + ', retry_count, output' + orderedFailures;
  const result = await db.query<FailedJobDetails>(statement);
  return result.rows;
}

/** Keep retry details and stored output out of subscription upgrade reports. */
export async function failedJobSummaries(db: Query): Promise<FailedJob[]>
{
  const statement = summaryFields + orderedFailures;
  const result = await db.query<FailedJob>(statement);
  return result.rows;
}

/** Commit a cancellation only if the selected job is still a failed original. */
export function cancelFailedJob(db: Db, id: string): Promise<JobIdentity>
{
  /** Cancel one failed original without changing its diagnostic copy. */
  async function cancel(tx: Query)
  {
    const statement = "UPDATE pgboss.job SET state = 'cancelled', completed_on = now() " +
      `WHERE id = $1 AND ${failedOriginal} RETURNING id, name`;
    const parameters = [id];
    const result = await tx.query<JobIdentity>(statement, parameters);
    if (result.rows.length !== 1)
      throw new Error('No failed job was found with that id');
    return result.rows[0]!;
  }

  return db.transaction(cancel);
}
