import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';
import { databases } from '@opencrane/authz/testing';
import { natsFixture } from '@opencrane/event-store/testing';
import { installMemoryPolicy } from '@opencrane/tools-catalogue/memory-policy';
import { readToolPolicy } from '@opencrane/models/tool-policy';
import { history } from '@opencrane/event-store/event-history';
import { connectProjectionDb } from '@opencrane/projections/postgres';
import { mcpCatalogue } from '@opencrane/projections/mcp-catalogue';
import { expect, it, onTestFinished } from 'vitest';
import { gatewayServices } from '../../../infra/dev-stack/private-gateway.ts';

async function keepsCatalogueDuringPersonalCredentialWork() {
  const storage = await databases();
  const databaseUrl = await storage.postgres();
  const nats = await natsFixture();
  function databaseFailed(error: Error) {
    throw error;
  }
  const database = connectProjectionDb(databaseUrl, databaseFailed);
  async function cleanup() {
    await database.close();
    await nats.close();
    await storage.close();
  }
  onTestFinished(cleanup);
  await mcpCatalogue.create(database.db);
  await installMemoryPolicy(nats.store, 'test');
  const records = await history(nats.store, 'mcp-memory', 'test');
  for (const record of records) {
    await mcpCatalogue.apply(database.db, record.event, record.sequence);
  }
  const source = await readFile(new URL('../src/models-main.ts', import.meta.url), 'utf8');
  const construction = /const watch = (remoteCatalogueWatch\([^;]+\));/u.exec(source);
  expect(construction).not.toBeNull();
  async function lead(locked: typeof database.db) {
    async function requireDispatchLeader() {
      await locked.query('SELECT 1');
    }
    let watch: ReturnType<typeof gatewayServices.remoteCatalogueWatch> | undefined;
    function constructWatch(...args: Parameters<typeof gatewayServices.remoteCatalogueWatch>) {
      watch = gatewayServices.remoteCatalogueWatch(...args);
      return watch;
    }
    // Run the entrypoint's actual construction with the normal two-connection pool.
    const context = { db: database, locked, events: nats, silo: 'test',
      requireDispatchLeader, remoteCatalogueWatch: constructWatch };
    runInNewContext(construction![1]!, context);
    if (!watch) {
      throw new Error('Models did not construct its catalogue watcher');
    }
    const activeWatch = watch;
    try {
      await activeWatch.check();
      const before = await readToolPolicy(nats.store, 'test', 'memory');
      async function holdCredential() {
        // Keep the other session busy as a credential read or provider request would.
        await expect(activeWatch.check()).resolves.toEqual([undefined]);
        activeWatch.requireCurrent('memory');
      }
      await database.db.lock!('connection-stage:personal', holdCredential);
      const after = await readToolPolicy(nats.store, 'test', 'memory');
      expect(after.policyRevision).toBe(before.policyRevision);
    } finally {
      activeWatch.close();
    }
  }
  await database.db.lock!('budget-leader:test', lead);
}

it('keeps Memory available while a personal credential holds the spare database session',
  keepsCatalogueDuringPersonalCredentialWork);
