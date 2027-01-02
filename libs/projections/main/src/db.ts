/** @file Define the database operations a projection can perform while applying events. */

/** Match a projection's PostgreSQL advisory lock for acquisition, checks and release. */
export function projectionLockKey(name: string): string
{
  return `opencrane:projection:${name}`;
}

/** Identify the PostgreSQL response when a lock cannot be acquired in time. */
const lockNotAvailable = '55P03';

/** Distinguish a delayed lock from a failed query before retrying a projection or rebuild. */
export function lockTimedOut(error: Error): boolean
{
  return 'code' in error && error.code === lockNotAvailable;
}

/** Tell callers that a read ran out of time, so they can answer that data is unavailable. */
export class QueryDeadlineExceeded extends Error {
  /** Use a fixed message that contains no SQL or values. */
  constructor() {
    super('Database read expired');
    this.name = 'QueryDeadlineExceeded';
  }
}

/** Run SQL inside the transaction or connection that the caller controls. */
export interface Query {
  /**
   * Return the matching rows. With a deadline on the `performance.now()` clock, PostgreSQL
   * connections stop the read at that time.
   */
  query<Row extends Record<string, unknown> = Record<string, unknown>>(
    sql: string,
    parameters?: unknown[],
    options?: { deadline: number },
  ): Promise<{
    /** Hold the rows returned by the statement, in its order. */
    rows: Row[];
  }>;
}

/** Open transactions and take locks as well as run queries. */
export interface Db extends Query {
  /** Commit all the work together, or undo all of it when the work throws. */
  transaction<T>(work: (transaction: Query) => Promise<T>): Promise<T>;
  /**
   * Let only one worker at a time do the named work. Use the database passed to the work, because
   * it holds the lock. The options limit the wait for the lock.
   */
  lock?<T>(name: string, work: (db: Db) => Promise<T>,
    options?: { timeoutMs: number; signal?: AbortSignal }): Promise<T>;
}
