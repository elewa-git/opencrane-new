/** @file Resume side conversations left incomplete by an earlier failure. */
import { setTimeout as delay } from 'node:timers/promises';
import type { Logger } from '@opencrane/observability/service-logger.types';
import { recoverPage } from '@opencrane/conversations/child-recovery';
import type {
  ChildRequestOptions as Options,
} from '@opencrane/conversations/children/requests/types';

/** Wait between pages and slow down when the outcome is uncertain. */
export async function watchChildRequests(options: Options, logger: Logger,
  signal: AbortSignal) {
  let after = 0;
  let backoffMs = 1000;
  const runOptions = { signal };
  while (!signal.aborted) {
    try {
      const page = await recoverPage(options, after, logger, signal);
      after = page.after;
      backoffMs = page.retry ? Math.min(backoffMs * 2, 30_000) : 1000;
    } catch {
      if (!signal.aborted) {
        backoffMs = Math.min(backoffMs * 2, 30_000);
        logger.warn('Child recovery is unavailable; requests remain queued');
      }
    }
    try {
      await delay(backoffMs, undefined, runOptions);
    } catch (error) {
      if (!signal.aborted) {
        throw error;
      }
    }
  }
}

/** Stop recovery before Server closes its database and event store connections. */
export function startChildRecovery(options: Options, logger: Logger) {
  const stop = new AbortController();
  const work = watchChildRequests(options, logger, stop.signal);
  /** Restart Server if the recovery loop exits unexpectedly. */
  function failed() {
    logger.fatal('Child recovery stopped; restarting the server');
    process.exit(1);
  }
  void work.catch(failed);
  /** Wait for the current page to finish before closing connections. */
  return async function closeChildRecovery() {
    stop.abort();
    await work;
    logger.info('Child recovery stopped cleanly');
  };
}
