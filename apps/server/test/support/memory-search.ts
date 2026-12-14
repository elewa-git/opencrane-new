import type { Query } from '@opencrane/projections';
import { expect, vi } from 'vitest';

export async function readBoundedFactPage<Result>(db: Query,
  get: (url: string) => PromiseLike<Result>, url: string): Promise<Result> {
  const read = db.query.bind(db);
  const textIds: unknown[] = [];
  async function observeRows<Row extends Record<string, unknown>>(sql: string, values?: unknown[],
    options?: { deadline: number }) {
    const result = await read<Row>(sql, values, options);
    for (const row of result.rows) {
      if (typeof row['search_text'] === 'string') {
        textIds.push(row['memory_id']);
      }
    }
    return result;
  }
  const observation = vi.spyOn(db, 'query').mockImplementation(observeRows);
  try {
    const response = await get(url);
    // Keep the look-ahead row and later matches in PostgreSQL, including their text.
    expect(textIds).toHaveLength(20);
    return response;
  } finally {
    observation.mockRestore();
  }
}
