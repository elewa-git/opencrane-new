import { parseEventByType } from '@opencrane/events/parse';
import {
  memoryValueEventSchema,
  type MemoryIdentity,
  memoryMaintenanceBoundDataSchema,
  memoryForgottenEventSchema,
  memoryForgottenDataSchema,
  memoryMaintenanceRecordedDataSchema,
} from '@opencrane/events-memory-records';
import type { EventEnvelope } from '@opencrane/events-envelope/types';
import { memoryTextSchema } from '@opencrane/events-memory-text';
import type { Query } from '@opencrane/projections/db';
import type { Projection } from '@opencrane/projections/runner';
import type { StoredEvent } from '@opencrane/event-store/contract';
import { memoryErasureHistory } from '@opencrane/projections-memory-key-custody/erasure';
import { memoryIdentity } from '@opencrane/projections-memory-key-custody';
import { shouldReplaceMemoryRevision } from './memory-revision.ts';

type SavedMemoryWrite = ReturnType<typeof memoryValueEventSchema.parse>['data'];
type MemoryWrite = Extract<SavedMemoryWrite, { schemaVersion: 1 }>;

/** Set up searchable facts, revision links and the record of saved changes. */
async function create(db: Query): Promise<void> {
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

async function drop(db: Query): Promise<void> {
  await db.query(`DROP TABLE IF EXISTS memory_maintenance_reviews, memory_maintenance_runs,
    memory_maintenance_bindings,
    memory_dependencies, memory_changes, memory_facts`);
}

function ignored(): Promise<void> {
  return Promise.resolve();
}

function checkedEvent(envelope: EventEnvelope) {
  const checked = parseEventByType(envelope);
  if (!checked.success) {
    throw new Error('Invalid saved memory event');
  }
  return checked.event;
}

function requiresPreparation(): Promise<void> {
  return Promise.reject(new Error('Memory projection requires ProjectionRunner preparation'));
}

function metadata(current: MemoryWrite | null): unknown[] {
  if (current === null) {
    return [null, null, null, null, null, null, '[]'];
  }
  return [current.scopeKind, current.ownerId, current.revision, current.kind, current.pinned,
    current.expiresAt, JSON.stringify(current.sources)];
}

/** Give the index and query the same words and keep each hyphenated identifier whole. */
export function memorySearchTerms(text: string): string[] {
  const normalised = text.normalize('NFC');
  const lower = normalised.toLocaleLowerCase('und');
  const wordPattern = /[\p{L}\p{M}\p{N}]+/gu;
  const groups: string[] = [];
  let previousEnd = 0;
  for (const match of lower.matchAll(wordPattern)) {
    const word = match[0];
    const previous = groups.at(-1);
    if (previous !== undefined && lower.slice(previousEnd, match.index) === '-') {
      groups[groups.length - 1] = `${previous}-${word}`;
    } else {
      groups.push(word);
    }
    previousEnd = match.index + word.length;
  }
  return groups;
}

/** Index words for prefix matching and keep complete identifiers for exact matching. */
function indexTerms(text: string | null) {
  if (text === null) return { words: null, identifiers: null };
  const terms = memorySearchTerms(text);
  const words: string[] = [];
  const identifiers: string[] = [];
  for (const term of terms) {
    const parts = term.split('-');
    words.push(...parts);
    // PostgreSQL cannot store a lexeme over 2046 bytes. A query is much shorter.
    if (parts.length > 1 && Buffer.byteLength(term) <= 2046) identifiers.push(term);
  }
  return { words: words.join(' '), identifiers };
}

/** Store each historical link once. A repeated write may still add a new dependency. */
async function saveDependencies(db: Query, fact: string[], current: MemoryWrite | null) {
  let added = 0;
  if (!current) return added;
  for (const dependency of current.dependsOn) {
    const edge = [...fact, current.revision, dependency.memoryId, dependency.revision];
    const result = await db.query(`INSERT INTO memory_dependencies VALUES ($1,$2,$3,$4,$5,$6)
      ON CONFLICT DO NOTHING RETURNING dependency_id`, edge);
    added += result.rows.length;
  }
  return added;
}

type PreviousFact = {
  revision: string | number | null;
  content_status: string;
  dependency_count: number | null;
};

/** Only replay can recover missing links from an older projection. */
function savedLinkCount(previous: PreviousFact | undefined, added: number) {
  if (!previous) return added;
  if (previous.dependency_count === null) return null;
  return previous.dependency_count + added;
}

/** Keep one current fact and the links from every revision, including repeated writes. */
async function writeMemory(db: Query, event: ReturnType<typeof memoryValueEventSchema.parse>,
  text: string | null, status: string, position: number): Promise<void> {
  const data = event.data;
  const current = 'schemaVersion' in data ? data : null;
  const fact = [event.silo, data.scopeId, data.memoryId];
  const added = await saveDependencies(db, fact, current);
  const previous = await db.query<PreviousFact>(`SELECT revision, content_status, dependency_count
    FROM memory_facts WHERE silo=$1 AND scope_id=$2 AND memory_id=$3`, fact);
  const saved = previous.rows[0];
  const linkCount = savedLinkCount(saved, added);
  const revision = saved?.revision == null ? null : Number(saved.revision);
  const replace = shouldReplaceMemoryRevision(revision, current?.revision ?? null);
  // Keep tombstones permanent. Older writes contribute links without replacing the fact.
  if (saved?.content_status === 'erased' || !replace) {
    if (added > 0 && linkCount !== null) {
      await db.query(`UPDATE memory_facts SET dependency_count=$4
        WHERE silo=$1 AND scope_id=$2 AND memory_id=$3`, [...fact, linkCount]);
    }
    await writeChange(db, event, data, current, position);
    return;
  }
  const fields = metadata(current);
  // Match the event validator's millisecond precision, including dates before year one.
  const expiresAtMs = current?.expiresAt ? Date.parse(current.expiresAt) : null;
  const { words, identifiers } = indexTerms(text);
  const values = [...fact, ...fields, data.ciphertext, data.keyId, status, text, position,
    event.time, words, linkCount, expiresAtMs, identifiers];
  // Whole identifiers have no positions, so only their words contribute to text rank.
  const searchVector = "to_tsvector('simple',$17) || array_to_tsvector($20::text[])";
  await db.query(`INSERT INTO memory_facts
    (silo, scope_id, memory_id, scope_kind, owner_id, revision, kind, pinned, expires_at,
      sources, ciphertext, key_id, content_status, search_text, search_vector, position, saved_at,
      dependency_count, expires_at_ms)
    VALUES
    ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,${searchVector},$15,$16,$18,$19)
    ON CONFLICT (silo, scope_id, memory_id) DO UPDATE SET
    scope_kind=$4, owner_id=$5, revision=$6, kind=$7, pinned=$8, expires_at=$9,
    sources=$10, ciphertext=$11, key_id=$12, content_status=$13,
    search_text=$14, search_vector=${searchVector}, position=$15, saved_at=$16,
    dependency_count=$18, expires_at_ms=$19`, values);
  await writeChange(db, event, data, current, position);
}

async function writeChange(
  db: Query, event: EventEnvelope, data: SavedMemoryWrite, current: MemoryWrite | null,
  position: number,
): Promise<void> {
  // Record what the event changed, so deleting a key cannot rewrite this history.
  let outcome = event.type === 'memory.corrected' ? 'corrected' : 'written';
  if (current === null) {
    outcome = 'quarantined';
  }
  const change = [event.silo, data.scopeId, event.id, event.commandId ?? null,
    event.principal?.kind ?? null, event.principal?.id ?? null, data.memoryId,
    current?.revision ?? null, outcome, position, event.time];
  await db.query('INSERT INTO memory_changes VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)', change);
}

async function hideMemoryFacts(db: Query, silo: string, scopeId: string, hidden: string[]) {
  if (hidden.length === 0) {
    return;
  }
  const parameters = [silo, scopeId, hidden];
  // Clear every dependent copy together, including links saved after the tombstone.
  await db.query(`UPDATE memory_facts SET content_status='erased', search_text=NULL,
    search_vector=NULL, sources='[]', ciphertext='', key_id=''
    WHERE silo=$1 AND scope_id=$2 AND memory_id=ANY($3::text[])`, parameters);
}

/** Keep the direct erasure distinct from the copies it makes unusable. */
function prepareForgotten(envelope: EventEnvelope,
  erasure: Awaited<ReturnType<typeof memoryErasureHistory>> | undefined) {
  const saved = memoryForgottenEventSchema.parse(envelope);
  if (!('schemaVersion' in saved.data) || !erasure) {
    throw new Error('Memory change is not supported by this projection yet');
  }
  const data = memoryForgottenDataSchema.parse(saved.data);
  const hidden = [...erasure.hidden(saved.silo, data.scopeId)];
  /** Hide the complete set of affected facts and record the request together. */
  async function applyForgotten(db: Query, _event: EventEnvelope, position: number) {
    await hideMemoryFacts(db, saved.silo, data.scopeId, hidden);
    await db.query(`UPDATE memory_facts SET revision=$4, forgotten=TRUE
      WHERE silo=$1 AND scope_id=$2 AND memory_id=$3`,
      [saved.silo, data.scopeId, data.memoryId, data.revision]);
    const change = [saved.silo, data.scopeId, saved.id, saved.commandId ?? null,
      saved.principal?.kind ?? null, saved.principal?.id ?? null, data.memoryId,
      data.revision, 'forgotten', position, saved.time];
    await db.query('INSERT INTO memory_changes VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)',
      change);
  }
  return applyForgotten;
}

function prepareMaintenance(envelope: EventEnvelope) {
  const parsed = parseEventByType(envelope);
  if (!parsed.success) {
    throw new Error('Invalid saved maintenance event');
  }
  const binding = envelope.type === 'memory.maintenance_bound';
  const data = binding
    ? memoryMaintenanceBoundDataSchema.parse(envelope.data)
    : memoryMaintenanceRecordedDataSchema.parse(envelope.data);
  async function applyMaintenance(db: Query, _event: EventEnvelope, position: number) {
    const values = [envelope.silo, data.scopeId, JSON.stringify(data), position, envelope.time];
    if (binding) {
      await db.query(`INSERT INTO memory_maintenance_bindings
        (silo, scope_id, data, position, saved_at) VALUES ($1,$2,$3,$4,$5)
        ON CONFLICT (silo, scope_id) DO UPDATE SET data=$3, position=$4, saved_at=$5`, values);
    } else {
      const runValues = [envelope.silo, data.scopeId, envelope.id,
        JSON.stringify(data), position, envelope.time];
      await db.query(`INSERT INTO memory_maintenance_runs
        (silo, scope_id, event_id, data, position, saved_at)
        VALUES ($1,$2,$3,$4,$5,$6)`, runValues);
      const run = memoryMaintenanceRecordedDataSchema.parse(envelope.data);
      if (run.action === 'no_changes') {
        await saveMaintenanceReview(db, envelope.silo, run.scopeId, run);
      }
    }
  }
  return applyMaintenance;
}

async function saveMaintenanceReview(db: Query, silo: string, scopeId: string,
  run: ReturnType<typeof memoryMaintenanceRecordedDataSchema.parse>) {
  // Keep one review for each fact version and one for the scope's highest reviewed position.
  const references = [{ memoryId: '', position: 0, revision: 0,
    expiresAt: null }, ...run.inputRefs];
  for (const reference of references) {
    const previous = await db.query<{ data: unknown }>(
      `SELECT data FROM memory_maintenance_reviews
       WHERE silo=$1 AND scope_id=$2 AND memory_id=$3
         AND revision=$4 AND fact_position=$5`,
      [silo, scopeId, reference.memoryId, reference.revision, reference.position]);
    if (previous.rows[0]) {
      const saved = memoryMaintenanceRecordedDataSchema.parse(previous.rows[0].data);
      const replace = reference.memoryId === ''
        ? (run.reviewedPosition ?? 0) > (saved.reviewedPosition ?? 0)
        : run.intendedAt >= saved.intendedAt;
      if (!replace) {
        continue;
      }
    }
    await db.query(`INSERT INTO memory_maintenance_reviews
      (silo, scope_id, memory_id, revision, fact_position, data)
      VALUES ($1,$2,$3,$4,$5,$6)
      ON CONFLICT (silo, scope_id, memory_id, revision, fact_position) DO UPDATE SET data=$6`,
      [silo, scopeId, reference.memoryId, reference.revision, reference.position,
        JSON.stringify(run)]);
  }
}

function checkedMemoryValue(envelope: EventEnvelope) {
  const saved = memoryValueEventSchema.parse(checkedEvent(envelope));
  if (saved.type === 'memory.corrected' && !('schemaVersion' in saved.data)) {
    throw new Error('Memory change is not supported by this projection yet');
  }
  return saved;
}

function hiddenStatus(identity: MemoryIdentity | null,
  erasure: Awaited<ReturnType<typeof memoryErasureHistory>> | undefined) {
  if (!identity || !erasure) {
    return undefined;
  }
  if (erasure.hidden(identity.silo, identity.scopeId).has(identity.memoryId)) {
    return 'erased';
  }
  const superseded = erasure.superseded(identity.silo, identity.scopeId);
  if (identity.revision <= (superseded.get(identity.memoryId) ?? 0)) {
    return 'superseded';
  }
  return undefined;
}

/** Give replay only decryption access, so it cannot create or delete a revision key. */
export function memoryProjection(custody: {
  decrypt(identity: MemoryIdentity, value: { ciphertext: string; keyId: string }):
    string | null | Promise<string | null>;
}): Projection {
  let erasure: Awaited<ReturnType<typeof memoryErasureHistory>> | undefined;
  async function inspectHistory(events: AsyncIterable<StoredEvent>) {
    erasure = await memoryErasureHistory(events);
  }
  /** Resolve keys and validate Memory events before opening a database transaction. */
  async function prepare(envelope: EventEnvelope): Promise<Projection['apply']> {
    if (envelope.type === 'memory.cleanup_recorded') {
      checkedEvent(envelope);
      return ignored;
    }
    if (envelope.type === 'memory.maintenance_bound' ||
      envelope.type === 'memory.maintenance_recorded') {
      return prepareMaintenance(envelope);
    }
    if (envelope.type === 'memory.forgotten') {
      return prepareForgotten(envelope, erasure);
    }
    if (envelope.type !== 'memory.written' && envelope.type !== 'memory.corrected') {
      if (envelope.type.startsWith('memory.')) {
        throw new Error('Memory change is not supported by this projection yet');
      }
      return ignored;
    }
    const parsed = checkedMemoryValue(envelope);
    const identity = memoryIdentity(parsed);
    const data = parsed.data;
    let text: string | null = null;
    let status = 'quarantined';
    const prohibition = hiddenStatus(identity, erasure);
    if (prohibition) {
      status = prohibition;
    } else if (identity !== null) {
      text = await custody.decrypt(identity, data);
      if (text !== null) text = text.normalize('NFC');
      status = 'available';
      if (text === null) {
        status = 'unavailable';
      } else if (!memoryTextSchema.safeParse(text).success) {
        text = null;
        status = 'quarantined';
      }
    }
    /** Save the fact and remove any dependent text before advancing the checkpoint. */
    async function apply(db: Query, _event: EventEnvelope, position: number): Promise<void> {
      await writeMemory(db, parsed, text, status, position);
      if (identity && erasure) {
        const affected = [...erasure.hidden(identity.silo, identity.scopeId)];
        await hideMemoryFacts(db, identity.silo, identity.scopeId, affected);
      }
    }
    return apply;
  }
  return { name: 'memory', create, drop, inspectHistory, prepare, apply: requiresPreparation };
}

/** Read only one silo and scope; callers must check permission before using this query. */
export async function readMemoryFactIds(
  db: Query, silo: string, scopeId: string, search?: string,
): Promise<{ memory_id: string }[]> {
  const parameters = [silo, scopeId];
  let searchClause = '';
  if (search !== undefined) {
    parameters.push(search);
    searchClause = " AND search_vector @@ to_tsquery('simple', $3)";
  }
  const result = await db.query<{ memory_id: string }>(`SELECT memory_id FROM memory_facts
    WHERE silo=$1 AND scope_id=$2 AND content_status='available'${searchClause}
    ORDER BY position, memory_id`, parameters);
  return result.rows;
}
