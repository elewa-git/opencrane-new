import { EventEmitter } from 'node:events';
import type { Pool, PoolClient } from 'pg';
import { expect, it, vi } from 'vitest';
import { pgDb } from '../src/pg.ts';

async function acquiresUncontendedLock() {
  let elapsed = 0;
  const clock = vi.spyOn(performance, 'now').mockImplementation(now);
  function now() {
    return elapsed;
  }
  async function query() {
    elapsed += 40;
    return { rows: [] };
  }
  const session = new EventEmitter();
  const release = vi.fn();
  const client = Object.assign(session, { query: vi.fn(query), release });
  async function connect() {
    return client as unknown as PoolClient;
  }
  const pool = { connect } as unknown as Pool;
  const database = pgDb(pool);
  function save() {
    return Promise.resolve('saved');
  }
  try {
    const options = { timeoutMs: 100 };
    await expect(database.lock!('uncontended-command', save, options)).resolves.toBe('saved');
    expect(release).toHaveBeenCalledExactlyOnceWith(false);
    expect(client.query).toHaveBeenCalledTimes(4);
  } finally {
    clock.mockRestore();
  }
}
it('acquires an unheld command lock without setting the same SQL timeout twice',
  acquiresUncontendedLock);
