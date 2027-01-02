/** @file Read whole tables in a fixed order so that a rebuild can compare live and new rows. */
import type { Query } from "@opencrane/projections/db";

/**
 * Return every row as text, so that two tables can be compared. Pass only fixed table and column names, because they become part of the SQL.
 */
export async function tableText(db: Query, table: string, order: string): Promise<string>
{
  const result = await db.query(`SELECT * FROM ${table} ORDER BY ${order}`);
  return JSON.stringify(result.rows);
}
