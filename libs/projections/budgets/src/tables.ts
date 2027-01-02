/**
 * @file Create the spending tables used by both the live budget records and a rebuild.
 *
 * Callers pass a fixed table name, because the name becomes part of the SQL.
 */
import type { Query } from '@opencrane/projections/db';

/** Index the original reservation time for each spending filter. */
async function createBudgetCalls(db: Query, table: string) {
  await db.query(`CREATE TABLE IF NOT EXISTS ${table} (
    silo TEXT NOT NULL, reservation_id TEXT NOT NULL, permit_id TEXT NOT NULL,
    position BIGINT NOT NULL, paying_group_id TEXT, assistant_id TEXT,
    reserved_at TEXT NOT NULL, held_cents BIGINT NOT NULL, settled_cents BIGINT,
    evidence TEXT NOT NULL, PRIMARY KEY (silo, reservation_id))`);
  for (const [suffix, columns] of [
    ['position', 'silo, position'],
    ['payer', 'silo, paying_group_id, position'],
    ['assistant', 'silo, assistant_id, position'],
    ['scopes', 'silo, paying_group_id, assistant_id, position'],
    ['month', 'silo, left(reserved_at, 7), position'],
    ['month_payer', 'silo, left(reserved_at, 7), paying_group_id, position'],
    ['month_assistant', 'silo, left(reserved_at, 7), assistant_id, position'],
    ['month_scopes', 'silo, left(reserved_at, 7), paying_group_id, assistant_id, position'],
  ]) {
    await db.query(`CREATE INDEX IF NOT EXISTS ${table}_${suffix} ON ${table} (${columns})`);
  }
}

/** Keep each report separately so later evidence cannot hide a conflicting charge. */
async function createBudgetEffects(db: Query, table: string) {
  await db.query(`CREATE TABLE IF NOT EXISTS ${table} (
    silo TEXT NOT NULL, event_id TEXT NOT NULL, permit_id TEXT NOT NULL,
    position BIGINT NOT NULL, time TEXT NOT NULL, type TEXT NOT NULL, outcome TEXT,
    cost_cents BIGINT, settled_cents BIGINT, resolved_by TEXT, change_ref TEXT,
    PRIMARY KEY (silo, event_id))`);
  await db.query(`CREATE INDEX IF NOT EXISTS ${table}_position ON ${table} (silo, position)`);
  await db.query(`CREATE INDEX IF NOT EXISTS ${table}_permit
    ON ${table} (silo, permit_id, position)`);
}

/** Keep one current amount per permit and list it in reservation order. */
export async function createCurrentEffects(db: Query, table: string) {
  await db.query(`CREATE TABLE IF NOT EXISTS ${table} (
    silo TEXT NOT NULL, permit_id TEXT NOT NULL, position BIGINT NOT NULL,
    data JSONB NOT NULL, PRIMARY KEY (silo, permit_id))`);
  await db.query(`CREATE INDEX IF NOT EXISTS ${table}_position ON ${table} (silo, position)`);
}

export { createBudgetCalls, createBudgetEffects };
