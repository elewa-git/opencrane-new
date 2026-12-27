/** @file Create and remove the tables that hold searchable facts and their maintenance records. */
import type { Query } from '@opencrane/projections/db';

/** Set up searchable facts, revision links and the record of saved changes. */
export async function create(db: Query): Promise<void>
{
  await db.query(`CREATE TABLE IF NOT EXISTS memory_maintenance_runs (
    silo TEXT NOT NULL, scope_id TEXT NOT NULL, event_id TEXT NOT NULL, data JSONB NOT NULL,
    position BIGINT NOT NULL, saved_at TEXT,
    PRIMARY KEY (silo, scope_id, event_id))`);
  await db.query('ALTER TABLE memory_maintenance_runs ADD COLUMN IF NOT EXISTS saved_at TEXT');
  await db.query(`CREATE INDEX IF NOT EXISTS memory_maintenance_runs_order
    ON memory_maintenance_runs (silo, scope_id, position DESC)`);
  await db.query(`CREATE TABLE IF NOT EXISTS memory_maintenance_reviews (
    silo TEXT NOT NULL, scope_id TEXT NOT NULL, memory_id TEXT NOT NULL,
    revision BIGINT NOT NULL, fact_position BIGINT NOT NULL, data JSONB NOT NULL,
    PRIMARY KEY (silo, scope_id, memory_id, revision, fact_position))`);
  await db.query(`CREATE TABLE IF NOT EXISTS memory_maintenance_bindings (
    silo TEXT NOT NULL, scope_id TEXT NOT NULL, data JSONB NOT NULL, position BIGINT NOT NULL,
    saved_at TEXT,
    PRIMARY KEY (silo, scope_id))`);
  await db.query('ALTER TABLE memory_maintenance_bindings ADD COLUMN IF NOT EXISTS saved_at TEXT');
  await db.query(`CREATE TABLE IF NOT EXISTS memory_facts (
    silo TEXT NOT NULL, scope_id TEXT NOT NULL, memory_id TEXT NOT NULL,
    scope_kind TEXT, owner_id TEXT, revision BIGINT, kind TEXT, pinned BOOLEAN,
    expires_at TEXT, sources JSONB NOT NULL, ciphertext TEXT NOT NULL, key_id TEXT NOT NULL,
    content_status TEXT NOT NULL, search_text TEXT, search_vector TSVECTOR,
    position BIGINT NOT NULL, saved_at TEXT NOT NULL,
    PRIMARY KEY (silo, scope_id, memory_id))`);
  // Existing rows predate complete link tracking. Do not certify them with a default of zero.
  await db.query(`ALTER TABLE memory_facts
    ADD COLUMN IF NOT EXISTS expires_at_ms BIGINT,
    ADD COLUMN IF NOT EXISTS dependency_count INTEGER,
    ADD COLUMN IF NOT EXISTS forgotten BOOLEAN NOT NULL DEFAULT FALSE`);
  await db.query(`CREATE INDEX IF NOT EXISTS memory_facts_order
    ON memory_facts (silo, scope_id, position, memory_id)`);
  await db.query(`CREATE INDEX IF NOT EXISTS memory_facts_initial
    ON memory_facts (silo, scope_id, kind, memory_id COLLATE "C")`);
  await db.query(`CREATE INDEX IF NOT EXISTS memory_facts_search
    ON memory_facts USING GIN (search_vector)`);
  await db.query(`CREATE TABLE IF NOT EXISTS memory_dependencies (
    silo TEXT NOT NULL, scope_id TEXT NOT NULL, memory_id TEXT NOT NULL,
    revision BIGINT NOT NULL, dependency_id TEXT NOT NULL, dependency_revision BIGINT NOT NULL,
    PRIMARY KEY (silo, scope_id, memory_id, revision, dependency_id, dependency_revision))`);
  await db.query(`ALTER TABLE memory_dependencies DROP CONSTRAINT memory_dependencies_pkey`);
  await db.query(`ALTER TABLE memory_dependencies ADD PRIMARY KEY
    (silo, scope_id, memory_id, revision, dependency_id, dependency_revision)`);
  await db.query(`CREATE TABLE IF NOT EXISTS memory_changes (
    silo TEXT NOT NULL, scope_id TEXT NOT NULL, change_id TEXT NOT NULL, command_id TEXT,
    principal_kind TEXT, principal_id TEXT, memory_id TEXT NOT NULL, revision BIGINT,
    outcome TEXT NOT NULL, position BIGINT NOT NULL, saved_at TEXT NOT NULL,
    PRIMARY KEY (silo, scope_id, change_id))`);
  await db.query(`CREATE INDEX IF NOT EXISTS memory_changes_order
    ON memory_changes (silo, scope_id, position)`);
}

/** Remove every Memory table so that a rebuild can start again. */
export async function drop(db: Query): Promise<void>
{
  await db.query(`DROP TABLE IF EXISTS memory_maintenance_reviews, memory_maintenance_runs,
    memory_maintenance_bindings,
    memory_dependencies, memory_changes, memory_facts`);
}
