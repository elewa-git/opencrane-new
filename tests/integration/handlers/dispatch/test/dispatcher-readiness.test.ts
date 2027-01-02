import { expect, it } from 'vitest';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { natsFixture } from '@opencrane/nats-broker-fixture';
import { pgDb } from '@opencrane/projections-database/postgres';
import { Pool } from 'pg';
import { dispatch, provisionDispatcher } from '@opencrane/handlers-dispatcher';
import { HandlerRuntime } from '@opencrane/handlers-queue';
import { logger } from '@opencrane/handlers-fixture';

it('withdraws readiness while a failed dispatch waits for database unlock', async () => {
  const nats = await natsFixture();
  const directory = await mkdtemp(`${tmpdir()}/dispatcher-readiness-`);
  const marker = `${directory}/ready`;
  await writeFile(marker, String(process.pid));
  const unlockStarted = Promise.withResolvers<void>();
  const releaseUnlock = Promise.withResolvers<void>();
  const state = { silo: 'test', manifest: '[]', sequence: '0' };
  const client = {
    on() {},
    removeListener() {},
    release() {},
    async query(query: string | { text: string }) {
      const sql = typeof query === 'string' ? query : query.text;
      if (sql.includes('pg_advisory_unlock')) {
        unlockStarted.resolve();
        await releaseUnlock.promise;
      }
      if (sql.startsWith('SELECT silo, manifest, sequence')) {
        return { rows: [state] };
      }
      return { rows: [] };
    },
  };
  const pool = Object.assign(new Pool(), {
    query(sql: string) {
      if (sql.startsWith('SELECT silo, manifest, sequence')) {
        return Promise.resolve({ rows: [state] });
      }
      return Promise.resolve({ rows: [] });
    },
    connect() {
      return Promise.resolve(client);
    },
  });
  const db = pgDb(pool);
  const runtime = new HandlerRuntime({ db, logger, silo: 'test', handlers: [] });
  let ready = false;
  let readinessRemoval: Promise<void> | undefined;
  const stop = new AbortController();
  function withdrawReadiness() {
    readinessRemoval = rm(marker, { force: true });
  }
  stop.signal.addEventListener('abort', withdrawReadiness, { once: true });
  async function markReady() {
    ready = true;
    await nats.dispatcherConnection.close();
  }
  function dispatchFailed() {
    stop.abort();
  }
  await provisionDispatcher(nats.connection);
  const hooks = { ready: markReady, failed: dispatchFailed };
  const task = dispatch(nats.dispatcherConnection, runtime, stop.signal, hooks);
  void task.catch(() => undefined);
  try {
    await unlockStarted.promise;
    expect(ready).toBe(true);
    await readinessRemoval;
    await expect(readFile(marker)).rejects.toThrow('ENOENT');
  } finally {
    releaseUnlock.resolve();
    await task.catch(() => undefined);
    await nats.close();
    await pool.end();
    await rm(directory, { recursive: true, force: true });
  }
}, 15_000);
