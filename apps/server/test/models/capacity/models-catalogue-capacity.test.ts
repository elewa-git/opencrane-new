/** @file Keep catalogue reads available while a credential lookup holds a database session. */

import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';
import { it, onTestFinished } from 'vitest';

import { databases } from '@opencrane/authz-fixture';
import { natsFixture } from '@opencrane/nats-broker-fixture';
import { installMemoryPolicy } from '@opencrane/tools-catalogue/memory-policy';
import { readToolPolicy } from '@opencrane/tools-review/choices';
import { history } from '@opencrane/event-store/event-history';
import { connectProjectionDb } from '@opencrane/projections-database/postgres';
import { mcpCatalogue } from '@opencrane/projections-tools-register';

import { gatewayServices } from '../../../../../infra/dev-stack/private-gateway.ts';

/** Read the current policy before and during a blocked credential lookup. */
async function keepsCatalogueDuringPersonalCredentialWork()
{
  const storage = await databases();
  const databaseUrl = await storage.postgres();
  const nats = await natsFixture();
  /** Fail this test if the database connection drops. */
  function databaseFailed(error: Error)
  {
    throw error;
  }
  const database = connectProjectionDb(databaseUrl, databaseFailed);
  /** Release the connections before stopping the test services. */
  async function cleanup()
  {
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
  const source = await readFile(new URL('../../../src/models-main.ts', import.meta.url), 'utf8');
  const construction = /const watch = (remoteCatalogueWatch\([^;]+\));/u.exec(source);
  assert.ok(construction?.[1]);
  const expression = construction[1];
  /** Keep the budget writer active while the other requests run. */
  async function lead(locked: typeof database.db)
  {
    /** Check the leader can still read using its own session. */
    async function requireDispatchLeader()
    {
      await locked.query('SELECT 1');
    }
    let watch: ReturnType<typeof gatewayServices.remoteCatalogueWatch> | undefined;
    /** Capture the watcher constructed by the service so the test can close it. */
    function constructWatch(...args: Parameters<typeof gatewayServices.remoteCatalogueWatch>)
    {
      watch = gatewayServices.remoteCatalogueWatch(...args);
      return watch;
    }
    // Run the entrypoint's actual construction with the normal two-connection pool.
    const context = { db: database, locked, events: nats, silo: 'test',
      requireDispatchLeader, remoteCatalogueWatch: constructWatch };
    runInNewContext(expression, context);
    if (!watch) {
      throw new Error('Models did not construct its catalogue watcher');
    }
    const activeWatch = watch;
    try {
      await activeWatch.check();
      const before = await readToolPolicy(nats.store, 'test', 'memory');
      /** Hold the spare session while the watcher checks the current revision. */
      async function holdCredential()
      {
        // Keep the other session busy as a credential read or provider request would.
        const replies = await activeWatch.check();
        assert.deepEqual(replies, [undefined]);
        activeWatch.requireCurrent('memory');
      }
      await database.db.lock!('connection-stage:personal', holdCredential);
      const after = await readToolPolicy(nats.store, 'test', 'memory');
      assert.equal(after.policyRevision, before.policyRevision);
    } finally {
      activeWatch.close();
    }
  }
  await database.db.lock!('budget-leader:test', lead);
}

it('keeps Memory available while a personal credential holds the spare database session',
  keepsCatalogueDuringPersonalCredentialWork);
