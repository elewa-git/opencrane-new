/** @file Read whole tables in a fixed order so that a rebuild can compare live and new rows. */
import type { Query } from "@opencrane/projections/db";

/**
 * Return every row. Pass only fixed table and column names, because they become part of the SQL.
 */
export async function rows(db: Query, table: string, order: string)
{
  return (await db.query(`SELECT * FROM ${table} ORDER BY ${order}`)).rows;
}
