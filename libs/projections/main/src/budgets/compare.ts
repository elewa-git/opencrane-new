import type { Query } from '../db.ts';

/** Record the table version so an upgrade can check whether replay is needed. */
async function versions(db: Query) {
  await db.query('CREATE TABLE IF NOT EXISTS projection_versions (name TEXT PRIMARY KEY, version INTEGER NOT NULL)');
}

/** Read both sets of budget rows in silo order before comparing them. */
async function rows(db: Query, table: string) {
  return (await db.query(`SELECT * FROM ${table} ORDER BY silo`)).rows;
}

/** Read at most 200 rows after the last silo and record identifier. */
async function indexedRows(db: Query, table: string, key: string, after: [string, string]) {
  const result = await db.query<{ silo: string; row_id: string }>(
    `SELECT *, ${key} AS row_id FROM ${table} WHERE (silo, ${key}) > ($1, $2)
      ORDER BY silo, ${key} LIMIT 200`, after);
  return result.rows;
}

/** Compare the live and replayed tables in the same order without loading them in full. */
async function sameRows(db: Query, table: string, key: 'reservation_id' | 'event_id' | 'permit_id') {
  let after: [string, string] = ['', ''];
  while (true) {
    const live = await indexedRows(db, table, key, after);
    const replayed = await indexedRows(db, `${table}_replay`, key, after);
    if (JSON.stringify(live) !== JSON.stringify(replayed)) return false;
    if (live.length < 200) return true;
    const last = live.at(-1)!;
    after = [last.silo, last.row_id];
  }
}

export { rows, sameRows, versions };
