/**
 * @file Run projections on PGlite, a PostgreSQL that runs inside the process.
 *
 * Tests use it to check projections without a database server.
 */
import type { PGlite, Transaction } from "@electric-sql/pglite";
import type { Db } from "@opencrane/projections/db";

/** Name the values that projections send with a statement. */
type SqlValue = string | number | boolean | Date | null | undefined | string[];

/** The caller owns the engine and closes it after the runner stops. */
export function pgliteDb(engine: PGlite): Db {
  const db: Db = {
    /** Run one statement in the test database. */
    query: (sql, parameters) => engine.query(sql, parameters),
    /** Keep the work's changes only if all of it succeeds. */
    transaction: (work) =>
    {
      /** Give the work a query that stays inside the open transaction. */
      function runWork(transaction: Transaction)
      {
        /** Run each statement inside the open transaction. */
        function query<Row extends object>(sql: string, parameters?: SqlValue[])
        {
          return transaction.query<Row>(sql, parameters);
        }
        return work({ query });
      }
      return engine.transaction(runWork);
    },
    /** Run the work directly: a test database has one user. */
    lock: (_name, work) => work(db),
  };
  return db;
}
