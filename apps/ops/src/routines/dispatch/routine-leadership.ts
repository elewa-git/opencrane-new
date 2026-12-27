/** @file Keep the active worker’s database lease separate from routine claims. */
import { setTimeout as delay } from 'node:timers/promises';
import { connectProjectionDb } from '@opencrane/projections-database/postgres';
import { QueryDeadlineExceeded, type Db } from '@opencrane/projections/db';
import { createLogger } from '@opencrane/observability';
import type { Logger } from '@opencrane/observability/service-logger.types';

interface Options {
  databaseUrl: string;
  silo: string;
  signal: AbortSignal;
  logger?: Logger;
}
interface Leadership {
  signal: AbortSignal;
  checkCurrent: (deadline: number) => Promise<boolean>;
}

const safeMessages = new Set([
  'Database lock acquisition cancelled or expired', 'Database lock acquisition expired',
  'Database lock session lost', 'Database read expired', 'Query read timeout',
  'Connection terminated unexpectedly', 'Connection terminated',
  'Connection terminated due to connection timeout', 'Routine scan unavailable',
]);
const safeCodes = new Set(['55P03', '57014', '57P01', 'ECONNREFUSED', 'ECONNRESET', 'ETIMEDOUT']);

/** Log only recognised messages and codes, never a query or an address. */
function logFailure(logger: Logger, error: unknown, phase: string) {
  let message = 'Unclassified error';
  let code: string | undefined;
  // Keep known adapter causes, but never copy arbitrary messages, SQL, addresses or stacks.
  if (error instanceof Error) {
    if (safeMessages.has(error.message)) {
      message = error.message;
    }
    if ('code' in error && typeof error.code === 'string' && safeCodes.has(error.code)) {
      code = error.code;
    }
  }
  const err = { message, code };
  const fields = { phase, err };
  logger.error(fields, 'Routine leadership failed');
}

/** Tell a slow query apart from a lost database session. */
function isReadTimeout(error: unknown) {
  if (error instanceof QueryDeadlineExceeded) {
    return true;
  }
  return error instanceof Error && error.message === 'Query read timeout';
}

/** Check the lease repeatedly and cancel the work when a check throws. */
async function monitorLeadership(signal: AbortSignal,
  checkCurrent: Leadership['checkCurrent'], cancel: () => void): Promise<void> {
  try {
    while (!signal.aborted) {
      await checkCurrent(performance.now() + 1000);
      const delayOptions = { signal };
      await delay(100, undefined, delayOptions);
    }
  } catch {
    // Cancel the protected work if the ownership check throws; the database lock may be lost.
    cancel();
  }
}

/** Record the private cause and give the caller a fixed error. */
function leadershipRefused(logger: Logger, error: unknown, phase: string) {
  logFailure(logger, error, phase);
  return new Error('Routine leadership unavailable');
}

/** Keep one session for the whole callback, including its cancellation cleanup. */
export async function withRoutineLeadership(options: Options,
  work: (lease: Leadership) => Promise<void>): Promise<void> {
  const stop = new AbortController();
  const logger = options.logger ?? createLogger('routine-leadership');
  let phase = 'acquire';
  let database: ReturnType<typeof connectProjectionDb> | undefined;
  /** Stop the protected work and any wait for the lock. */
  function cancel() {
    stop.abort();
  }
  const listenerOptions = { once: true };
  options.signal.addEventListener('abort', cancel, listenerOptions);
  if (options.signal.aborted) {
    cancel();
  }
  /** Cancel the work when its database session is lost. */
  function sessionFailed(error: Error) {
    logFailure(logger, error, 'session');
    cancel();
  }
  /** Run the work while this session holds the lock, then drain its checks. */
  async function held(locked: Db) {
    phase = 'work';
    const checks = new Set<Promise<boolean>>();
    /** Query the locked session to prove that this worker still owns the lease. */
    async function verify(deadline: number) {
      if (stop.signal.aborted || performance.now() >= deadline) {
        return false;
      }
      try {
        const queryDeadline = Math.min(deadline, performance.now() + 1000);
        const queryOptions = { deadline: queryDeadline };
        await locked.query('SELECT 1', [], queryOptions);
        return !stop.signal.aborted && performance.now() < deadline;
      } catch (error) {
        logFailure(logger, error, 'probe');
        // Refuse this operation on expiry. Only a session failure ends ownership:
        // PostgreSQL keeps its session lock while a delayed query is still running.
        if (!isReadTimeout(error)) {
          cancel();
        }
        return false;
      }
    }
    /** Track each check so the session is not returned while one is running. */
    async function checkCurrent(deadline: number) {
      const pending = verify(deadline);
      checks.add(pending);
      try {
        return await pending;
      } finally {
        checks.delete(pending);
      }
    }
    const watching = monitorLeadership(stop.signal, checkCurrent, cancel);
    try {
      const lease = { signal: stop.signal, checkCurrent };
      await work(lease);
      phase = 'release';
    } finally {
      // Refuse captured callbacks before draining checks and returning the session.
      cancel();
      await watching;
      await Promise.allSettled(checks);
    }
  }
  try {
    database = connectProjectionDb(options.databaseUrl, sessionFailed);
    const acquisition = { timeoutMs: 1000, signal: stop.signal };
    await database.db.lock!(`routine-leader:${options.silo}`, held, acquisition);
  } catch (error) {
    throw leadershipRefused(logger, error, phase);
  } finally {
    cancel();
    options.signal.removeEventListener('abort', cancel);
    await database?.close();
  }
}
