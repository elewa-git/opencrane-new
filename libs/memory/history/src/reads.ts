/** @file Read whole facts within one Memory snapshot and check the cursor for each later page. */

import { createHmac, timingSafeEqual } from 'node:crypto';

import { z } from 'zod';

import { memoryRevisionIdentitySchema } from '@opencrane/events-memory-records';
import { sha256HexOfJson } from '@opencrane/events-digest';
import { recordIdSchema } from '@opencrane/events-fields/ids';
import { MemoryRefused } from '@opencrane/memory';
import type { MemoryOptions, Scope } from '@opencrane/memory/access/types';
import { RevisionStatus } from '@opencrane/memory-recorded-facts/memory-lineage.types';
import { memorySearchTerms } from '@opencrane/projections-memory-facts';
import {
  MemoryFactKind, MemoryReadReason, MemoryReadStatus,
} from '@opencrane/protocol-memory-reads/values';

import { sourceStatuses } from './detail-sources.ts';
import type {
  DetailRow, FactRow, MemoryPageSettings, PageOptions, PageRow, Snapshot, SnapshotOptions,
} from './facts.types.ts';

/** Refuse a cursor or command whose original facts have changed. */
export class MemoryConflict extends Error
{
}

const identifier = recordIdSchema;
const text = z.string();
const whole = z.int();
const revision = z.coerce.number();
const emptySearch = '';
const cursorCharacters = 2_000;
const boundedCursor = text.max(cursorCharacters);
const defaultSnapshotMs = 10_000;
const searchOrder = 'exact-pin-rank-id-v4';
const unavailablePage = 'Memory page unavailable';

/** Keep the page cursor optional so a new query can start at its first match. */
export const readInput = z.strictObject({
  q: text.default(emptySearch), cursor: boundedCursor.optional(),
});

/** Accept only an encoded scope id in the request path. */
export const readParams = z.strictObject({ scopeId: memoryRevisionIdentitySchema.shape.scopeId });

/** Check the optional owner fields before deciding which scopes the member may open. */
export const scopeInput = z.strictObject({
  assistantId: identifier.optional(), groupId: identifier.optional(),
});

/** Keep Memory queries, pages and commands within their published limits. */
export const limits = {
  /** Allow this many UTF-8 bytes in one saved fact. */
  textBytes: 4_096,
  /** Include at most this many whole records or size notices. */
  pageFacts: 20,
  /** Count the final encoded page, including its cursor. */
  pageBytes: 16_384,
  /** Measure the query after Unicode normalisation. */
  queryBytes: 256,
  /** Count each part of a hyphenated term separately. */
  queryTerms: 8,
  /** Bound the original statements and messages behind one fact. */
  sources: 8,
  /** Bound the saved revisions on which one fact may depend. */
  dependencies: 32,
  /** Limit the complete command body before checking it. */
  commandBytes: 16_384,
};

/** Refuse oversized input and use the same literal words as the search index. */
function searchTerms(query: string)
{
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
  if (prefix.length > limits.queryTerms || (query.trim() !== emptySearch && prefix.length === 0)) {
    throw new z.ZodError([]);
  }
  return { exactWords: exactWords.join(' & ') || null,
    exactIdentifiers: exactIdentifiers.join(' & ') || null, prefix: prefix.join(' & ') };
}

/** Check that Memory has caught up with this scope before reading its facts. */
export async function memorySnapshot(options: SnapshotOptions, scope: Scope,
  deadline = performance.now() + defaultSnapshotMs): Promise<Snapshot>
{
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
function cursorSignature(secret: string, encoded: string)
{
  const signature = createHmac('sha256', secret);
  signature.update(`memory-page:${encoded}`);
  return signature.digest();
}

/** Keep the original time and next offset when the member asks for another page. */
export function pageCursor(secret: string, binding: string, offset: number, asOf: Date)
{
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
  if (cursor === undefined)
{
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
    const schema = z.tuple([z.literal(binding), whole.nonnegative(), z.iso.datetime()]);
    const encodedPage = decoded.toString();
    const [, offset, savedTime] = schema.parse(JSON.parse(encodedPage));
    return { offset, asOf: new Date(savedTime) };
  } catch (cause) {
    if (cause instanceof Error)
      throw new MemoryConflict(undefined, { cause });
    throw new MemoryConflict();
  }
}

const factSchema = z.object({ memory_id: identifier, revision,
  search_text: text.nullable(), kind: z.enum(Object.values(MemoryFactKind)), pinned: z.boolean(),
  expires_at: text.nullable(), content_status: z.string(), saved_at: z.string() });
const factColumns = `memory_id, revision, search_text, kind, pinned, expires_at,
  content_status, saved_at`;
const detailMetadataSchema = z.object({ memory_id: identifier,
  revision: revision.nullable(), expires_at: text.nullable(),
  content_status: z.string() });
/** Expose only the fields of a fact whose text is available. */
function publicFact(raw: FactRow)
{
  const row = factSchema.parse(raw);
  if (row.content_status !== MemoryReadStatus.Available || row.search_text === null) {
    throw new Error('Memory content unavailable');
  }
  return { memoryId: row.memory_id, revision: row.revision, text: row.search_text,
    kind: row.kind, pinned: row.pinned, expiresAt: row.expires_at, savedAt: row.saved_at };
}

/** Check the generation in each content query so a rebuild cannot mix two pages. */
function currentProjection()
{
  return `EXISTS (SELECT 1 FROM projection_checkpoints checkpoint
    JOIN projection_generations generation USING (name)
    WHERE checkpoint.name='memory' AND checkpoint.sequence >= $3 AND generation.generation=$4)`;
}

/** Select one extra identifier to detect another page, then load only the selected facts. */
function factPageSql(search: boolean)
{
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

/** Return whole facts within the caller's limits after it has authorised this scope. */
export async function listFacts(options: PageOptions,
  requester: string, scope: Scope,
  query: z.infer<typeof readInput>, settings: MemoryPageSettings)
{
  const { secret, bounds = limits } = settings;
  const terms = searchTerms(query.q);
  const state = await memorySnapshot(options, scope);
  const identity = [options.silo, requester, scope.scopeId, query.q.normalize('NFC'),
    searchOrder, state.position, state.generation];
  const binding = sha256HexOfJson(identity);
  const { offset, asOf } = readCursor(secret, binding, query.cursor);
  const pageFacts = Math.min(bounds.pageFacts, limits.pageFacts);
  const pageBytes = Math.min(bounds.pageBytes, limits.pageBytes);
  const values: (string | number | null)[] = [options.silo, scope.scopeId,
    state.position, state.generation, MemoryReadStatus.Available, asOf.getTime(), pageFacts, offset];
  const search = terms.prefix !== emptySearch;
  if (search) {
    values.push(terms.prefix, terms.exactWords, terms.exactIdentifiers);
  }
  const result = await options.db.query<PageRow>(factPageSql(search), values);
  await requireSameProjection(options, state);

  /** Keep one oversized fact from blocking every fact after it. */
  function pageFact(raw: PageRow, index: number)
  {
    const fact = publicFact(raw);
    const nextCursor = pageCursor(secret, binding, offset + index + 1, asOf);
    const single = { scopeId: scope.scopeId, facts: [fact], returnedCount: 1, nextCursor };
    if (Buffer.byteLength(JSON.stringify(single)) > pageBytes) {
      return { memoryId: fact.memoryId, revision: fact.revision, reason: MemoryReadReason.PageLimit };
    }
    return fact;
  }
  const page = result.rows.map(pageFact);
  const moreMatches = result.rows[0]?.['has_more'] === true;
  while (true) {
    let nextCursor: string | null = null;
    if (moreMatches || page.length < result.rows.length) {
      if (page.length === 0) {
        throw new Error(unavailablePage);
      }
      nextCursor = pageCursor(secret, binding, offset + page.length, asOf);
    }
    const response = { scopeId: scope.scopeId, facts: page, returnedCount: page.length, nextCursor };
    if (Buffer.byteLength(JSON.stringify(response)) <= pageBytes) {
      return { page: response, snapshot: state };
    }
    if (page.length === 0) {
      throw new Error(unavailablePage);
    }
    page.pop();
  }
}

/** Refuse a page assembled while the read tables were being rebuilt. */
async function requireSameProjection(options: Pick<MemoryOptions, 'db'>, state: Snapshot)
{
  const result = await options.db.query<{ sequence: string; generation: string }>(`
    SELECT sequence, generation FROM projection_checkpoints
    JOIN projection_generations USING (name) WHERE name='memory'`);
  const current = result.rows[0];
  if (!current || String(current.generation) !== state.generation ||
    Number(current.sequence) < state.position) {
    throw new Error('Memory rebuild in progress');
  }
}

/** Explain a missing key without revealing the text of its revision. */
function unavailableReason(status: string)
{
  if (status === RevisionStatus.Erased)
    return MemoryReadReason.Forgotten;
  if (status === MemoryReadReason.Quarantined)
    return MemoryReadReason.Quarantined;
  if (status === MemoryReadReason.Destroyed || status === MemoryReadStatus.Unavailable)
    return MemoryReadReason.Destroyed;
  return undefined;
}

/** Check the read tables and source permissions before returning a saved fact. */
export async function detailFact(options: MemoryOptions, requester: string, scope: Scope,
  memoryId: string)
{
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
  if (saved.content_status !== RevisionStatus.Erased && saved.expires_at !== null &&
    Date.parse(saved.expires_at) <= Date.now()) {
    throw new MemoryRefused();
  }
  const reason = unavailableReason(saved.content_status);
  if (reason) {
    // Explain why there is no text so the client can distinguish this from an outage.
    return { status: MemoryReadStatus.Unavailable, scopeId: scope.scopeId,
      memoryId: saved.memory_id, revision: saved.revision, reason } as const;
  }
  const fact = publicFact(row);
  const sources = await sourceStatuses(options, requester, row['sources']);
  const response = { scopeId: scope.scopeId, fact, sources };
  if (Buffer.byteLength(JSON.stringify(response)) > limits.pageBytes) {
    throw new Error('Memory detail exceeds size limit');
  }
  return response;
}
