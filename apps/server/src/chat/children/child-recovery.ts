/** @file Resume side conversations left incomplete by an earlier failure. */
import { setTimeout as delay } from 'node:timers/promises';

import { recoverPage } from '@opencrane/conversations-children-recovery';
import type { ChildRequestOptions } from '@opencrane/conversations-children-requests/types';
import { logCauseSchema } from '@opencrane/observability-sanitisation';
import type { Logger } from '@opencrane/observability/service-logger.types';

const pageIntervalMs = 1_000;
const maximumRetryDelayMs = 30_000;

/** Double the wait after an uncertain page, up to the longest permitted pause. */
function retryDelayMs(previousMs: number)
{
  return Math.min(previousMs * 2, maximumRetryDelayMs);
}

/** Resume at the last checked position and slow down when the outcome is uncertain. */
export async function watchChildRequests(
  options: ChildRequestOptions,
  logger: Logger,
  signal: AbortSignal,
)
{
  let after = 0;
  let backoffMs = pageIntervalMs;
  const runOptions = { signal };
  while (!signal.aborted)
  {
    try
    {
      const page = await recoverPage(options, after, logger, signal);
      after = page.after;
      backoffMs = page.retry ? retryDelayMs(backoffMs) : pageIntervalMs;
    }
    catch (error)
    {
      if (!signal.aborted)
      {
        backoffMs = retryDelayMs(backoffMs);
        const details = { err: logCauseSchema.parse(error) };
        logger.warn(details, 'Child recovery is unavailable; requests remain queued');
      }
    }
    try
    {
      await delay(backoffMs, undefined, runOptions);
    }
    catch (error)
    {
      if (!signal.aborted)
        throw error;
    }
  }
}

/** Restart Server if the recovery loop exits unexpectedly, keeping the cause in the log. */
async function monitorChildRecovery(work: Promise<void>, logger: Logger)
{
  try
  {
    await work;
  }
  catch (error)
  {
    const details = { err: logCauseSchema.parse(error) };
    logger.fatal(details, 'Child recovery stopped; restarting the server');
    process.exit(1);
  }
}

/** Stop recovery before Server closes its database and event store connections. */
export function startChildRecovery(options: ChildRequestOptions, logger: Logger)
{
  const stop = new AbortController();
  const work = watchChildRequests(options, logger, stop.signal);
  void monitorChildRecovery(work, logger);

  /** Wait for the current page to finish before closing connections. */
  return async function closeChildRecovery()
  {
    stop.abort();
    await work;
    logger.info('Child recovery stopped cleanly');
  };
}
