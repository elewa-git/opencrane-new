import { sha256HexOfJson } from '@opencrane/events/digest';
import { memoryScopeId, type Query } from '@opencrane/projections';
import { memorySnapshot, pageCursor } from '../../src/memory/reads.ts';
import type { MemoryOptions } from '../../src/memory/access.ts';
import { expect, vi } from 'vitest';

export async function readBoundedFactPage<Result>(db: Query,
  get: (url: string) => PromiseLike<Result>, url: string): Promise<Result> {
  const read = db.query.bind(db);
  let textRows = 0;
  async function observeRows<Row extends Record<string, unknown>>(sql: string, values?: unknown[],
    options?: { deadline: number }) {
    const result = await read<Row>(sql, values, options);
    for (const row of result.rows) {
      if (typeof row['search_text'] === 'string') {
        textRows += 1;
      }
    }
    return result;
  }
  const observation = vi.spyOn(db, 'query').mockImplementation(observeRows);
  try {
    const response = await get(url);
    // Keep the look-ahead row and later matches in PostgreSQL, including their text.
    expect(textRows).toBe(20);
    return response;
  } finally {
    observation.mockRestore();
  }
}

type SearchResponse = { statusCode: number; json(): unknown };

export async function checkInvoicePages(options: MemoryOptions, secret: string,
  get: (url: string, member: string) => PromiseLike<SearchResponse>) {
  const ownerId = 'invoice-reader';
  const scopeId = memoryScopeId(options.silo, 'person', ownerId);
  const scope = { scopeId, scopeKind: 'person' as const, ownerId };
  const path = `/api/memory/${scopeId}/facts`;
  const query = 'inv-12';
  const response = await get(`${path}?q=${query}`, ownerId);
  expect(response.statusCode).toBe(200);
  expect(response.json()).toMatchObject({ facts: [
    { memoryId: 'exact' }, { memoryId: 'z-pin' }, { memoryId: 'a-prefix' },
  ], returnedCount: 3, nextCursor: null });

  const browse = await get(path, ownerId);
  expect(browse.json()).toMatchObject({ facts: [
    { memoryId: 'z-pin' }, { memoryId: 'a-prefix' }, { memoryId: 'exact' },
  ], returnedCount: 3, nextCursor: null });

  const state = await memorySnapshot(options, scope);
  const oldOrder = [options.silo, ownerId, scopeId, query, 'pin-exact-rank-id',
    state.position, state.generation];
  const cursor = pageCursor(secret, sha256HexOfJson(oldOrder), 1, new Date());
  const stale = await get(`${path}?q=${query}&cursor=${encodeURIComponent(cursor)}`, ownerId);
  expect(stale.statusCode).toBe(409);
  expect(stale.json()).toEqual({ status: 'refused' });
}
