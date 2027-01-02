/** @file Compare live and replayed spending by the saved values in each column. */

import { isDeepStrictEqual } from 'node:util';

import type { z } from 'zod';

import type { Query } from '@opencrane/projections/db';

/** Select the installed index that pairs each live row with the same saved record. */
export const BudgetRecordKey = {
  /** Identify a call by its original reservation. */
  Reservation: 'reservation_id',
  /** Keep each report about a charge separate. */
  Event: 'event_id',
  /** Identify the latest charge for one permit. */
  Permit: 'permit_id',
} as const;

type RecordKey = typeof BudgetRecordKey[keyof typeof BudgetRecordKey];
type JsonField = z.infer<z.ZodJSONSchema>;
type BudgetRow = { silo: string; state: JsonField };
type IndexedRow = { silo: string; row_id: string; [column: string]: JsonField };

/** Read the same number of live and replayed rows before advancing both indexes. */
const batchSize = 200;

/** Record the table version so an upgrade can check whether replay is needed. */
export async function versions(db: Query)
{
  await db.query('CREATE TABLE IF NOT EXISTS projection_versions (name TEXT PRIMARY KEY, version INTEGER NOT NULL)');
}

/** Read one ordered JSON balance per silo, including every saved field. */
async function budgetRows(db: Query, table: string)
{
  const result = await db.query<BudgetRow>(`SELECT * FROM ${table} ORDER BY silo`);
  return result.rows;
}

/** Ignore column and object key order while preserving array order and exact balances. */
export async function sameBudgetRows(db: Query)
{
  const live = await budgetRows(db, 'model_budgets');
  const replayed = await budgetRows(db, 'model_budgets_replay');
  return isDeepStrictEqual(live, replayed);
}

/** Read a bounded batch after the last silo and record identifier. */
async function indexedRows(db: Query, table: string, key: RecordKey, after: [string, string])
{
  const result = await db.query<IndexedRow>(
    `SELECT *, ${key} AS row_id FROM ${table} WHERE (silo, ${key}) > ($1, $2)
      ORDER BY silo, ${key} LIMIT ${batchSize}`, after);
  return result.rows;
}

/** Compare each column by name, including nullable amounts and original UTC timestamps. */
export async function sameRows(db: Query, table: string, key: RecordKey)
{
  let after: [string, string] = ['', ''];
  while (true) {
    const live = await indexedRows(db, table, key, after);
    const replayed = await indexedRows(db, `${table}_replay`, key, after);
    if (!isDeepStrictEqual(live, replayed))
      return false;
    if (live.length < batchSize)
      return true;
    const last = live.at(-1)!;
    after = [last.silo, last.row_id];
  }
}
