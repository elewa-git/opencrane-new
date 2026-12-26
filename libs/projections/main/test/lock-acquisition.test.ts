import { Pool } from 'pg';
import { expect, it, vi } from 'vitest';
import { pgDb } from '../src/pg.ts';

async function acquiresUncontendedLock() {
  const connectionString = process.env['PG_TEST_URL'];
  if (!connectionString) throw new Error('PG_TEST_URL must name the disposable test database');
  const pool = new Pool({ connectionString, max: 1 });
  const client = await pool.connect();
  const queries = vi.spyOn(client, 'query');
  client.release();
  const database = pgDb(pool);
  function save() {
    return Promise.resolve('saved');
  }
  try {
    const options = { timeoutMs: 100 };
    await expect(database.lock!('uncontended-command', save, options)).resolves.toBe('saved');
    expect(pool.idleCount).toBe(1);
    expect(pool.waitingCount).toBe(0);
    expect(queries).toHaveBeenCalledTimes(4);
  } finally {
    queries.mockRestore();
    await pool.end();
  }
}
it('acquires an unheld command lock without setting the same SQL timeout twice',
  acquiresUncontendedLock);
