/**
 * @file Run projections on PGlite, a PostgreSQL that runs inside the process.
 *
 * Tests use it to check projections without a database server.
 */
import type { PGlite } from "@electric-sql/pglite";
import type { Db } from "@opencrane/projections/db";

/** The caller owns the engine and closes it after the runner stops. */
export function pgliteDb(engine: PGlite): Db {
  const db: Db = {
    query: (sql, parameters) => engine.query(sql, parameters),
    transaction: (work) =>
      engine.transaction((transaction) =>
        work({
          query: (sql, parameters) => transaction.query(sql, parameters),
        }),
      ),
    lock: (_name, work) => work(db),
  };
  return db;
}
