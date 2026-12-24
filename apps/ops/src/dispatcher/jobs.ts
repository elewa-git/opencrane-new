/** @file Inspect a failed job or cancel one original through the Ops command. */
import { parseArgs } from 'node:util';

import { cancelFailedJob, listFailedJobs } from '@opencrane/handlers-jobs';
import { createLogger } from '@opencrane/observability';
import { connectProjectionDb } from '@opencrane/projections/postgres';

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
