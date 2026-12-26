import { sha256HexOfJson } from '@opencrane/events-digest';
import { memorySearchTerms } from '@opencrane/projections/memory';
import { recordIdSchema } from '@opencrane/events-fields/ids';
import { createHmac, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import { MemoryRefused } from '@opencrane/memory';
import { sourceStatuses } from './detail-sources.ts';
import type { FactRow, PageRow, DetailRow } from './facts.types.ts';
import type { MemoryOptions, Scope } from '@opencrane/memory/access/types';

export class MemoryConflict extends Error {}
const identifier = recordIdSchema;
export const readInput = z.strictObject({ q: z.string().default(''),
  cursor: z.string().max(2000).optional() });
export const readParams = z.strictObject({ scopeId: z.string().regex(/^[a-f0-9]{64}$/u) });
export const scopeInput = z.strictObject({ assistantId: identifier.optional(),
  groupId: identifier.optional() });
export const limits = { textBytes: 4096, pageFacts: 20, pageBytes: 16384,
  queryBytes: 256, queryTerms: 8, sources: 8, dependencies: 32, commandBytes: 16384 };

/** Refuse oversized input and use the same literal words as the search index. */
function searchTerms(query: string) {
  const normalised = query.normalize('NFC');
  if (Buffer.byteLength(normalised) > limits.queryBytes) {
    throw new z.ZodError([]);
  }
  const groups = memorySearchTerms(normalised);
  const exactWords: string[] = [];
  const exactIdentifiers: string[] = [];
  const prefix: string[] = [];
  for (const group of groups) {
    const words = group.split('-');
    if (words.length === 1) {
      exactWords.push(group);
    } else {
      // The shared tokenizer allows only word characters and internal hyphens here.
      exactIdentifiers.push(`'${group}'`);
    }
    for (const word of words) {
      prefix.push(`${word}:*`);
    }
  }
  if (prefix.length > limits.queryTerms || (query.trim() !== '' && prefix.length === 0)) {
    throw new z.ZodError([]);
  }
  return { exactWords: exactWords.join(' & ') || null,
    exactIdentifiers: exactIdentifiers.join(' & ') || null, prefix: prefix.join(' & ') };
}

type Snapshot = { position: number; generation: string };
/** Check that Memory has caught up with this scope before reading its facts. */
export async function memorySnapshot(options: Pick<MemoryOptions, 'store' | 'db'>, scope: Scope,
  deadline = performance.now() + 10_000): Promise<Snapshot> {
  const position = await options.store.head(`scope-${scope.scopeId}`, deadline);
  const result = await options.db.query<{ sequence: string; generation: string }>(`
    SELECT sequence, generation FROM projection_checkpoints
    JOIN projection_generations USING (name) WHERE name='memory'`, [], { deadline });
  const row = result.rows[0];
  if (!row || Number(row.sequence) < position) {
    throw new Error('Memory unavailable');
  }
  return { position, generation: String(row.generation) };
}

/** Bind each page reference to the Memory reader that issued it. */
function cursorSignature(secret: string, encoded: string) {
  const signature = createHmac('sha256', secret);
  signature.update(`memory-page:${encoded}`);
  return signature.digest();
}
/** Keep the original time and next offset when the member asks for another page. */
export function pageCursor(secret: string, binding: string, offset: number, asOf: Date) {
  const payload = JSON.stringify([binding, offset, asOf.toISOString()]);
  const bytes = Buffer.from(payload);
  const encoded = bytes.toString('base64url');
  const signed = cursorSignature(secret, encoded);
  const signature = signed.toString('base64url');
  return `${encoded}.${signature}`;
}
/** Reject a page reference issued for a different request or changed since it was signed. */
export function readCursor(secret: string, binding: string, cursor?: string)
{
  if (cursor === undefined) {
    return { offset: 0, asOf: new Date() };
  }
  try {
    const [encoded, signature, extra] = cursor.split('.');
    if (!encoded || !signature || extra !== undefined) {
      throw new MemoryConflict();
    }
    const expected = cursorSignature(secret, encoded);
    const supplied = Buffer.from(signature, 'base64url');
    if (supplied.length !== expected.length || !timingSafeEqual(supplied, expected)) {
      throw new MemoryConflict();
    }
    const decoded = Buffer.from(encoded, 'base64url');
    const schema = z.tuple([z.literal(binding), z.int().nonnegative(), z.iso.datetime()]);
    const [, offset, savedTime] = schema.parse(JSON.parse(decoded.toString()));
    return { offset, asOf: new Date(savedTime) };
  } catch {
    throw new MemoryConflict();
  }
}

const factSchema = z.object({ memory_id: identifier, revision: z.coerce.number(),
  search_text: z.string().nullable(), kind: z.enum(['fact', 'preference']), pinned: z.boolean(),
  expires_at: z.string().nullable(), content_status: z.string(), saved_at: z.string() });
const factColumns = `memory_id, revision, search_text, kind, pinned, expires_at,
  content_status, saved_at`;
const detailMetadataSchema = z.object({ memory_id: identifier,
  revision: z.coerce.number().nullable(), expires_at: z.string().nullable(),
  content_status: z.string() });
/** Expose only the fields of a fact whose text is available. */
function publicFact(raw: FactRow) {
  const row = factSchema.parse(raw);
  if (row.content_status !== 'available' || row.search_text === null) {
    throw new Error('Memory content unavailable');
  }
  return { memoryId: row.memory_id, revision: row.revision, text: row.search_text,
    kind: row.kind, pinned: row.pinned, expiresAt: row.expires_at, savedAt: row.saved_at };
}

/** Check the generation in each content query so a rebuild cannot mix two pages. */
function currentProjection() {
  return `EXISTS (SELECT 1 FROM projection_checkpoints checkpoint
    JOIN projection_generations generation USING (name)
    WHERE checkpoint.name='memory' AND checkpoint.sequence >= $3 AND generation.generation=$4)`;
}

/** Select one extra identifier to detect another page, then load only the selected facts. */
function factPageSql(search: boolean) {
  let scores = '';
  let filter = '';
  let order = 'pinned DESC, memory_id';
  if (search) {
    scores = `, ($10::text IS NULL OR search_vector @@ to_tsquery('simple',$10))
      AND ($11::tsquery IS NULL OR search_vector @@ $11::tsquery) AS exact_match,
      ts_rank_cd(search_vector,to_tsquery('simple',$9)) AS text_rank`;
    filter = "AND search_vector @@ to_tsquery('simple',$9)";
    order = 'exact_match DESC, pinned DESC, text_rank DESC, memory_id';
  }
  return `WITH candidates AS MATERIALIZED (
    SELECT memory_id, pinned${scores} FROM memory_facts
    WHERE silo=$1 AND scope_id=$2 AND ${currentProjection()} AND content_status=$5
      AND (expires_at IS NULL OR expires_at_ms > $6::bigint)
      ${filter}
    ORDER BY ${order} LIMIT ($7::integer + 1) OFFSET $8
  ), page AS (
    SELECT memory_id, row_number() OVER (ORDER BY ${order}) AS ordinal,
      count(*) OVER () > $7 AS has_more
    FROM candidates ORDER BY ${order} LIMIT $7
  )
  SELECT ${factColumns}, page.has_more FROM page JOIN memory_facts USING (memory_id)
  WHERE silo=$1 AND scope_id=$2 ORDER BY page.ordinal`;
}

export type MemoryPageSettings = {
  secret: string;
  bounds?: Pick<typeof limits, 'pageFacts' | 'pageBytes'>;
};

/** Return whole facts within the caller's limits after it has authorised this scope. */
export async function listFacts(options: Pick<MemoryOptions, 'db' | 'silo' | 'store'>,
  requester: string, scope: Scope,
  query: z.infer<typeof readInput>, settings: MemoryPageSettings) {
  const { secret, bounds = limits } = settings;
  const terms = searchTerms(query.q);
  const state = await memorySnapshot(options, scope);
  const identity = [options.silo, requester, scope.scopeId, query.q.normalize('NFC'),
    'exact-pin-rank-id-v4', state.position, state.generation];
  const binding = sha256HexOfJson(identity);
  const { offset, asOf } = readCursor(secret, binding, query.cursor);
  const pageFacts = Math.min(bounds.pageFacts, limits.pageFacts);
  const pageBytes = Math.min(bounds.pageBytes, limits.pageBytes);
  const values: (string | number | null)[] = [options.silo, scope.scopeId,
    state.position, state.generation, 'available', asOf.getTime(), pageFacts, offset];
  const search = terms.prefix !== '';
  if (search) {
    values.push(terms.prefix, terms.exactWords, terms.exactIdentifiers);
  }
  const result = await options.db.query<PageRow>(factPageSql(search), values);
  await requireSameProjection(options, state);

  /** Keep one oversized fact from blocking every fact after it. */
  function pageFact(raw: PageRow, index: number) {
    const fact = publicFact(raw);
    const nextCursor = pageCursor(secret, binding, offset + index + 1, asOf);
    const single = { scopeId: scope.scopeId, facts: [fact], returnedCount: 1, nextCursor };
    if (Buffer.byteLength(JSON.stringify(single)) > pageBytes) {
      return { memoryId: fact.memoryId, revision: fact.revision, reason: 'page_limit' };
    }
    return fact;
  }
  const page = result.rows.map(pageFact);
  const moreMatches = result.rows[0]?.['has_more'] === true;
  while (true) {
    let nextCursor: string | null = null;
    if (moreMatches || page.length < result.rows.length) {
      if (page.length === 0) {
        throw new Error('Memory page unavailable');
      }
      nextCursor = pageCursor(secret, binding, offset + page.length, asOf);
    }
    const response = { scopeId: scope.scopeId, facts: page, returnedCount: page.length, nextCursor };
    if (Buffer.byteLength(JSON.stringify(response)) <= pageBytes) {
      return { page: response, snapshot: state };
    }
    if (page.length === 0) {
      throw new Error('Memory page unavailable');
    }
    page.pop();
  }
}

/** Refuse a page assembled while the read tables were being rebuilt. */
async function requireSameProjection(options: Pick<MemoryOptions, 'db'>, state: Snapshot) {
  const result = await options.db.query<{ sequence: string; generation: string }>(`
    SELECT sequence, generation FROM projection_checkpoints
    JOIN projection_generations USING (name) WHERE name='memory'`);
  const current = result.rows[0];
  if (!current || String(current.generation) !== state.generation ||
    Number(current.sequence) < state.position) {
    throw new Error('Memory rebuild in progress');
  }
}

/** Check the read tables and source permissions before returning a saved fact. */
export async function detailFact(options: MemoryOptions, requester: string, scope: Scope,
  memoryId: string) {
  const state = await memorySnapshot(options, scope);
  const values = [options.silo, scope.scopeId, state.position, state.generation, memoryId];
  const result = await options.db.query<DetailRow>(`SELECT ${factColumns}, sources FROM memory_facts
    WHERE silo=$1 AND scope_id=$2 AND ${currentProjection()} AND memory_id=$5`, values);
  await requireSameProjection(options, state);
  const row = result.rows[0];
  if (!row) {
    throw new MemoryRefused();
  }
  const saved = detailMetadataSchema.parse(row);
  if (saved.content_status !== 'erased' && saved.expires_at !== null &&
    Date.parse(saved.expires_at) <= Date.now()) {
    throw new MemoryRefused();
  }
  const unavailableStatuses = ['destroyed', 'unavailable', 'quarantined', 'erased'];
  if (unavailableStatuses.includes(saved.content_status)) {
    // Treat the read table's unavailable value as a deleted key, not a service outage.
    let reason = 'destroyed';
    if (saved.content_status === 'quarantined') {
      reason = 'quarantined';
    }
    if (saved.content_status === 'erased') {
      reason = 'forgotten';
    }
    // Return an unavailable result so callers do not keep retrying a service failure.
    return { status: 'unavailable' as const, scopeId: scope.scopeId,
      memoryId: saved.memory_id, revision: saved.revision, reason };
  }
  const fact = publicFact(row);
  const sources = await sourceStatuses(options, requester, row['sources']);
  const response = { scopeId: scope.scopeId, fact, sources };
  if (Buffer.byteLength(JSON.stringify(response)) > limits.pageBytes) {
    throw new Error('Memory detail exceeds size limit');
  }
  return response;
}
