/**
 * @file Save a memory, its links to earlier memories and the record of the change.
 *
 * The Memory projection calls these after decryption. An older revision can add links, but it
 * cannot replace a newer fact or bring back an erased one.
 */
import { MemoryChangeEventType } from '@opencrane/events-memory-changes';
import { memoryValueEventSchema } from '@opencrane/events-memory-records';
import type { EventEnvelope } from '@opencrane/events-envelope/types';
import type { Query } from '@opencrane/projections/db';

import { shouldReplaceMemoryRevision } from './memory-revision.ts';
import {
  MemoryChange, MemoryContent, type MemoryWrite, type SavedMemoryWrite,
} from './models/memory-write.model.ts';
import { indexTerms } from './memory-search.logic.ts';

type ColumnValue = string | number | boolean | null | undefined;

/** List the column values for a record. Older records leave these columns empty. */
function metadata(current: MemoryWrite | null): ColumnValue[]
{
  if (current === null) {
    return [null, null, null, null, null, null, '[]'];
  }
  return [current.scopeKind, current.ownerId, current.revision, current.kind, current.pinned,
    current.expiresAt, JSON.stringify(current.sources)];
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

/** Describe what is already saved for the same memory. */
type PreviousFact = {
  revision: string | number | null;
  content_status: MemoryContent;
  dependency_count: number | null;
};

/** Only replay can recover missing links from an older projection. */
function savedLinkCount(previous: PreviousFact | undefined, added: number) {
  if (!previous) return added;
  if (previous.dependency_count === null) return null;
  return previous.dependency_count + added;
}

/** Keep one current fact and the links from every revision, including repeated writes. */
export async function writeMemory(db: Query, event: ReturnType<typeof memoryValueEventSchema.parse>,
  text: string | null, status: MemoryContent, position: number): Promise<void>
{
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
  if (saved?.content_status === MemoryContent.Erased || !replace) {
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

/** Add the write to the change history, even when it did not replace the current fact. */
async function writeChange(
  db: Query, event: EventEnvelope, data: SavedMemoryWrite, current: MemoryWrite | null,
  position: number,
): Promise<void>
{
  // Record what the event changed, so deleting a key cannot rewrite this history.
  let outcome: typeof MemoryChange[keyof typeof MemoryChange];
  if (current === null) {
    outcome = MemoryChange.Quarantined;
  } else if (event.type === MemoryChangeEventType.Corrected) {
    outcome = MemoryChange.Corrected;
  } else {
    outcome = MemoryChange.Written;
  }
  const change = [event.silo, data.scopeId, event.id, event.commandId ?? null,
    event.principal?.kind ?? null, event.principal?.id ?? null, data.memoryId,
    current?.revision ?? null, outcome, position, event.time];
  await db.query('INSERT INTO memory_changes VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)', change);
}

/** Erase the saved text, search words and encrypted copy of every listed memory. */
export async function hideMemoryFacts(db: Query, silo: string, scopeId: string, hidden: string[])
{
  if (hidden.length === 0) {
    return;
  }
  const parameters = [silo, scopeId, hidden, MemoryContent.Erased];
  // Clear every dependent copy together, including links saved after the tombstone.
  await db.query(`UPDATE memory_facts SET content_status=$4, search_text=NULL,
    search_vector=NULL, sources='[]', ciphertext='', key_id=''
    WHERE silo=$1 AND scope_id=$2 AND memory_id=ANY($3::text[])`, parameters);
}
