/** @file Run projection queries, transactions and exclusive locks on PostgreSQL connections. */
import { Pool as PgPool, type Pool, type PoolClient } from "pg";
import type { McpCatalogueRow } from '@opencrane/projections-tools-catalogue/types';
import { toolPolicySchema } from '@opencrane/protocol-tools-policy';
import { memberStateSchema } from '@opencrane/protocol-people-updates';
import { lockTimedOut, projectionLockKey, QueryDeadlineExceeded, type Db } from "@opencrane/projections/db";
import { mapMcpCatalogueRows } from '@opencrane/projections-tools-register/entries';
import { mapComputerRows, type ComputerDbRow } from '@opencrane/projections-computers';

import { logMemoryLockStep, MemoryLockStage } from './memory-lock-log.infra.ts';

/** Run a projection’s work on the one connection that holds its lock. */
function clientDb(client: PoolClient): Db {
  return {
    /** Run one statement, within the caller's deadline when there is one. */
    query(sql, parameters, options) {
      if (!options) return client.query(sql, parameters);
      const query = { text: sql, values: parameters ?? [],
        query_timeout: remainingQueryTime(options.deadline) };
      return client.query(query);
    },
    /** Keep the work's changes only if all of it succeeds. */
    async transaction(work) {
      try {
        await client.query("BEGIN");
        const result = await work({
          /** Run each statement on the connection that holds the transaction. */
          query: (sql, parameters) => client.query(sql, parameters),
        });
        await client.query("COMMIT");
        return result;
      } catch (error) {
        await client.query("ROLLBACK").catch((rollbackError: unknown) => {
          throw new AggregateError(
            [error, rollbackError],
            "Projection transaction and rollback failed",
            { cause: rollbackError },
          );
        });
        throw error;
      }
    },
    /** Run the work directly: this connection already holds the lock. */
    lock: (_name, work) => work(clientDb(client)),
  };
}

/** The caller owns the pool, TLS settings and pool error listener. */
export function pgDb(pool: Pool): Db {
  return {
    /** Run one statement, within the caller's deadline when there is one. */
    query(sql, parameters, options) {
      if (options) return queryBeforeDeadline(pool, sql, parameters, options.deadline);
      return pool.query(sql, parameters);
    },
    /** Keep the work's changes only if all of it succeeds. */
    async transaction(work) {
      const client = await pool.connect();
      let released = false;
      try {
        await client.query("BEGIN");
        const result = await work({
          /** Run each statement on the connection that holds the transaction. */
          query: (sql, parameters) => client.query(sql, parameters),
        });
        await client.query("COMMIT");
        return result;
      } catch (error) {
        try {
          await client.query("ROLLBACK");
        } catch (rollbackError) {
          client.release(true);
          released = true;
          throw new AggregateError(
            [error, rollbackError],
            "Projection transaction and rollback failed",
            { cause: rollbackError },
          );
        }
        throw error;
      } finally {
        // release after rollback failure was already handled above.
        if (!released) {
          client.release();
        }
      }
    },
    /** Hold a named lock on one connection until the work has stopped. */
    async lock(name, work, options) {
      const client = await acquireProjectionLock(pool, name, options);
      let lost = false;
      /** Note a lost connection, because the lock is lost with it. */
      function failed() {
        lost = true;
      }
      client.on('error', failed);
      try {
        options?.signal?.throwIfAborted();
        // Keep this session checked out until the callback has stopped its work.
        const result = await work(clientDb(client));
        if (lost) throw new Error('Database lock session lost');
        return result;
      } finally {
        try {
          await releaseProjectionLock(client, name, lost, options !== undefined);
        } finally {
          client.removeListener('error', failed);
        }
      }
    },
  };
}

/** Discard the connection if the lock or its timeout cannot be cleared safely. */
async function releaseProjectionLock(client: PoolClient, name: string, lost: boolean,
  resetTimeout: boolean) {
  try {
    if (!lost) {
      const unlock = { text: 'SELECT pg_advisory_unlock(hashtextextended($1, 0))',
        values: [projectionLockKey(name)], query_timeout: 1000 };
      await client.query(unlock);
      if (resetTimeout) {
        const reset = { text: 'RESET lock_timeout', query_timeout: 1000 };
        await client.query(reset);
      }
    }
  } catch (error) {
    client.release(true);
    throw error;
  }
  client.release(lost);
}

/** Check every 100 ms whether a waiting caller has given up. */
const acquisitionLockWaitMs = 100;

/**
 * Take the lock and return its connection. Stop when the time limit passes, the caller cancels or
 * the connection fails. A connection that cannot be used is closed.
 */
async function acquireProjectionLock(pool: Pool, name: string,
  options?: Parameters<NonNullable<Db['lock']>>[2])
{
  options?.signal?.throwIfAborted();
  const expired = Promise.withResolvers<never>();
  const deadline = options ? performance.now() + options.timeoutMs : Infinity;
  let client: PoolClient | undefined;
  let stopped = false;
  let released = false;
  /** Close the connection once, so it cannot return to the pool in an unknown state. */
  function release()
  {
    if (client && !released) {
      released = true;
      client.release(true);
    }
  }
  /** Stop waiting and close any connection already opened. */
  function cancel()
  {
    stopped = true;
    release();
    expired.reject(new Error('Database lock acquisition cancelled or expired'));
  }
  /** Treat a lost connection as a failed attempt. */
  function connectionFailed()
  {
    cancel();
  }
  /** Open a connection and wait for the lock. */
  async function acquire()
  {
    const connectionStarted = performance.now();
    client = await pool.connect();
    logMemoryLockStep(name, MemoryLockStage.Connection, connectionStarted);
    // Return a connection that arrived after the acquisition deadline without using it.
    if (isStopped()) {
      release();
      throw new Error('Database lock acquisition expired');
    }
    client.on('error', connectionFailed);
    await waitForProjectionLock(client, name, options?.timeoutMs, isStopped);
    if (isStopped())
      throw new Error('Database lock acquisition expired');
    return client;
  }
  /** Check whether the caller has given up or run out of time. */
  function isStopped()
  {
    return stopped || performance.now() >= deadline;
  }
  const timer = options ? setTimeout(cancel, options.timeoutMs) : undefined;
  options?.signal?.addEventListener('abort', cancel, { once: true });
  try {
    return await Promise.race([acquire(), expired.promise]);
  } catch (error) {
    stopped = true;
    release();
    throw error;
  } finally {
    clearTimeout(timer);
    options?.signal?.removeEventListener('abort', cancel);
    client?.removeListener('error', connectionFailed);
  }
}

/** Use bounded waits so a cancelled caller can leave before the current writer finishes. */
async function waitForProjectionLock(client: PoolClient, name: string,
  timeoutMs: number | undefined, stopped: () => boolean)
{
  if (timeoutMs !== undefined) {
    // Let PostgreSQL notice a cancelled socket even while another session holds the lock.
    const interval = Math.max(1, Math.min(acquisitionLockWaitMs, timeoutMs));
    const configuredAt = performance.now();
    await client.query("SELECT set_config('lock_timeout', $1, false)", [`${interval}ms`]);
    logMemoryLockStep(name, MemoryLockStage.ConfigureWait, configuredAt);
  }
  while (!stopped()) {
    try {
      const lockStarted = performance.now();
      await client.query('SELECT pg_advisory_lock(hashtextextended($1, 0))',
        [projectionLockKey(name)]);
      logMemoryLockStep(name, MemoryLockStage.AdvisoryLock, lockStarted);
      if (timeoutMs !== undefined && timeoutMs > acquisitionLockWaitMs) {
        // Avoid another SQL round trip when the acquisition already set this same timeout.
        // Preserve the caller's timeout for SQL lock waits inside the callback too.
        const configuredAt = performance.now();
        await client.query("SELECT set_config('lock_timeout', $1, false)", [`${timeoutMs}ms`]);
        logMemoryLockStep(name, MemoryLockStage.ConfigureWork, configuredAt);
      }
      return;
    } catch (error) {
      if (timeoutMs === undefined || !(error instanceof Error && lockTimedOut(error)))
        throw error;
    }
  }
  throw new Error('Database lock acquisition cancelled or expired');
}

/** Return the time left for a read, or throw when none is left. */
function remainingQueryTime(deadline: number) {
  const remaining = Math.floor(deadline - performance.now());
  if (remaining <= 0) throw new QueryDeadlineExceeded();
  return remaining;
}

/** Limit both the wait for a connection and the query to the caller’s deadline. */
async function queryBeforeDeadline<Row extends Record<string, unknown>>(pool: Pool,
  sql: string, parameters: unknown[] | undefined, deadline: number): Promise<{ rows: Row[] }> {
  const expired = Promise.withResolvers<never>();
  /** Tell the caller at the deadline, even while a connection is still pending. */
  function expire() {
    expired.reject(new QueryDeadlineExceeded());
  }
  const timer = setTimeout(expire, remainingQueryTime(deadline));
  /** Run the query with a matching PostgreSQL time limit. */
  async function read() {
    const client = await pool.connect();
    let completed = false;
    try {
      // Check again after waiting for a connection. Never start an expired query.
      remainingQueryTime(deadline);
      await client.query('BEGIN');
      const timeout = `${remainingQueryTime(deadline)}ms`;
      await client.query("SELECT set_config('statement_timeout', $1, true)", [timeout]);
      const result = await client.query<Row>(sql, parameters);
      remainingQueryTime(deadline);
      await client.query('COMMIT');
      completed = true;
      return result;
    } catch (error) {
      if (error instanceof Error && 'code' in error && error.code === '57014') {
        throw new QueryDeadlineExceeded();
      }
      throw error;
    } finally {
      // Destroy failed connections to roll back and clear their local timeout.
      client.release(!completed);
    }
  }
  try {
    // Bound pool acquisition as well as SQL. A late connection is released by read().
    return await Promise.race([read(), expired.promise]);
  } finally {
    clearTimeout(timer);
  }
}

// Allow one held connection and one query without letting each service reserve ten slots.
const ordinaryPoolConnections = 2;

/**
 * Open a small pool for projections and reads. The caller must handle connection errors through
 * `onError` and call `close` when it stops.
 */
export function connectProjectionDb(
  connectionString: string,
  onError: (error: Error) => void,
  maxConnections = ordinaryPoolConnections,
) {
  const poolOptions = {
    connectionString,
    connectionTimeoutMillis: 1000,
    max: maxConnections,
  };
  const pool = new PgPool(poolOptions);
  pool.on("error", onError);
  return {
    db: pgDb(pool),
    /** Close every connection in the pool. */
    close: () => pool.end(),
  };
}

/** LISTEN is ready before callers read, so a commit during catch-up cannot be missed. */
export async function connectMemberFeed(connectionString: string) {
  const poolOptions = { connectionString, max: ordinaryPoolConnections,
    connectionTimeoutMillis: 1000, query_timeout: 1000 };
  const pool = new PgPool(poolOptions);
  const listeners = new Set<() => void>();
  let failed = false;
  /** Tell each listener that members may have changed. */
  const wake = () => { for (const listener of listeners) listener(); };
  /** Refuse later reads and wake listeners so that they notice. */
  const fail = () => { failed = true; wake(); };
  pool.on('error', fail);
  const client = await pool.connect();
  client.on('error', fail);
  client.on('notification', wake);
  try {
    await client.query('LISTEN members_changed');
  } catch (error) {
    client.release(true);
    await pool.end();
    throw error;
  }
  /** Refuse to answer once the feed has lost its connection. */
  function check() { if (failed) throw new Error('Members feed unavailable'); }
  return {
    /** Call the listener after each change until the returned function is called. */
    listen(listener: () => void) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    /** Find the joined member who uses this sign-in account. */
    async memberId(silo: string, issuer: string, sub: string) {
      check();
      const result = await pool.query<{ member_id: string }>(`SELECT i.member_id FROM member_identities i
        JOIN members m USING (silo, member_id)
        WHERE i.silo = $1 AND i.issuer = $2 AND i.sub = $3 AND m.status = 'joined'`, [silo, issuer, sub]);
      // Ambiguous bindings are refused too; never choose a person's identity by row order.
      return result.rows.length === 1 ? result.rows[0]?.member_id : undefined;
    },
    /** Give the position of the newest member change in this silo. */
    async head(silo: string) {
      check();
      const result = await pool.query<{ position: string }>(
        'SELECT COALESCE(MAX(position), 0) AS position FROM member_changes WHERE silo = $1', [silo]);
      return Number(result.rows[0]?.position);
    },
    /** Say which rebuild of the members table is being read. */
    async generation() {
      check();
      const result = await pool.query<{ generation: string }>(
        "SELECT generation FROM projection_generations WHERE name = 'members'",
      );
      const generation = Number(result.rows[0]?.generation);
      if (!Number.isSafeInteger(generation)) throw new Error('Members generation unavailable');
      return generation;
    },
    /** Read up to 100 member changes after the given position. */
    async read(silo: string, since: number) {
      check();
      const result = await pool.query<{ position: string; member: unknown }>(
        'SELECT position, member FROM member_changes WHERE silo = $1 AND position > $2 ORDER BY position LIMIT 100', [silo, since]);
      return result.rows.map((row) => ({ position: Number(row.position), member: memberStateSchema.parse(row.member) }));
    },
    /** Stop the feed and close its connections. */
    async close() {
      failed = true;
      listeners.clear();
      client.release(true);
      await pool.end();
    },
  };
}

/**
 * Read the tool register through its own small pool. Reads fail after one second. Call `close` when
 * the server stops.
 */
export function connectMcpCatalogue(connectionString: string) {
  const poolOptions = { connectionString, max: ordinaryPoolConnections,
    connectionTimeoutMillis: 1000, query_timeout: 1000 };
  const pool = new PgPool(poolOptions);
  pool.on('error', () => undefined);
  return {
    /** Read one server's current tool policy. */
    async tools(silo: string, serverId: string) {
      const result = await pool.query<{ policy: unknown }>('SELECT policy FROM mcp_catalogue WHERE silo = $1 AND server_id = $2', [silo, serverId]);
      return toolPolicySchema.parse(result.rows[0]?.policy);
    },
    /** List the servers and tool modes registered in this silo. */
    async rows(silo: string) {
      const result = await pool.query<McpCatalogueRow>(`SELECT c.*,
        ARRAY_REMOVE(ARRAY_AGG(m.mode), NULL) AS modes
        FROM mcp_catalogue c LEFT JOIN mcp_tool_modes m USING (silo, server_id)
        WHERE c.silo = $1 GROUP BY c.silo, c.server_id ORDER BY c.position, c.server_id`, [silo]);
      return mapMcpCatalogueRows(result.rows);
    },
    /** Close every connection in the pool. */
    close: () => pool.end(),
  };
}

/**
 * Read the Computer list through its own small pool. Reads fail after one second. Call `close` when
 * the server stops.
 */
export function connectComputers(connectionString: string) {
  const poolOptions = { connectionString, max: ordinaryPoolConnections,
    connectionTimeoutMillis: 1000, query_timeout: 1000 };
  const pool = new PgPool(poolOptions);
  pool.on('error', () => undefined);
  return {
    /** List the Computers in this silo. */
    async rows(silo: string) {
      const result = await pool.query<ComputerDbRow>(`SELECT assistant_id, owner_id, kind, computer_id,
        generation, status, changed_at FROM computers WHERE silo = $1 ORDER BY position, assistant_id`, [silo]);
      return mapComputerRows(result.rows);
    },
    /** Close every connection in the pool. */
    close: () => pool.end(),
  };
}
