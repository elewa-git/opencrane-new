/** @file Inspect a failed job or cancel one original through the Ops command. */
import { parseArgs } from 'node:util';

import { cancelFailedJob, listFailedJobs } from '@opencrane/handlers-jobs';
import { createLogger } from '@opencrane/observability';
import { connectProjectionDb } from '@opencrane/projections-database/postgres';

import { OperatorCommand } from './upgrade-options.ts';

/** Read the job ID as text so the parser preserves leading zeroes. */
const textArgument = 'string';

/** Accept a UUID with either upper-case or lower-case hexadecimal digits. */
const jobIdPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/iu;

/** List lasting failures or deliberately stop retrying one failed original. */
export async function jobsCommand(arguments_: string[]): Promise<void>
{
  const options = { cancel: { type: textArgument } } as const;
  const input = { args: arguments_, options };
  const args = parseArgs(input);
  const connectionString = process.env['DATABASE_URL'];
  if (!connectionString)
    throw new Error('DATABASE_URL is required');
  const logger = createLogger(OperatorCommand.Jobs);

  /** Preserve the database error and make the command report a failed exit. */
  function databaseError(error: Error)
  {
    const fields = { err: error };
    logger.error(fields, 'Job command database connection failed');
    process.exitCode = 1;
  }

  const database = connectProjectionDb(connectionString, databaseError);
  try {
    const id = args.values.cancel;
    if (id) {
      if (!jobIdPattern.test(id))
        throw new Error('A failed job id must be a UUID');
      const cancelled = await cancelFailedJob(database.db, id);
      const receipt = { cancelled };
      const output = JSON.stringify(receipt);
      console.log(output);
      return;
    }
    const failedJobs = await listFailedJobs(database.db);
    const report = { failedJobs };
    const output = JSON.stringify(report);
    console.log(output);
  } finally {
    await database.close();
  }
}
