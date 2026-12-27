/** @file Check which database pool handles long credential work and short OAuth renewals. */

import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { stripTypeScriptTypes } from 'node:module';
import { runInNewContext } from 'node:vm';
import { it, onTestFinished } from 'vitest';

import { databases } from '@opencrane/authz/testing';
import { connectProjectionDb } from '@opencrane/projections/postgres';
import type { Db } from '@opencrane/projections/db';
import { profileLock } from '@opencrane/tools-accounts/personal/setup';

/** Hold an account lock while another account and a chat issue queries. */
async function keepsOtherChatWorkDuringPersonalCredentialWork()
{
  const storage = await databases();
  const address = await storage.postgres();
  /** Fail this test if the database connection drops. */
  function databaseFailed(error: Error)
  {
    throw error;
  }
  const database = connectProjectionDb(address, databaseFailed);
  const personalDb = connectProjectionDb(address, databaseFailed);
  /** Release the connections before stopping the test services. */
  async function cleanup()
  {
    await Promise.all([database.close(), personalDb.close()]);
    await storage.close();
  }
  onTestFinished(cleanup);
  const source = await readFile(new URL('../../../src/models-main.ts', import.meta.url), 'utf8');
  const selection = /\n +\}\n((?: +const [^;]+;\n)*) +const credentialOptions = await ([^;]+);/u;
  const construction = selection.exec(source);
  assert.ok(construction?.[2]);
  const expression = construction[1] + construction[2];
  const store = {};
  const actor = { store, writer: {} };
  let coordination: Pick<Db, 'lock'> | undefined;

  /** Reject any database commands or spending operations in the dispatch settings. */
  function personalDispatchOptions(selected: Pick<Db, 'lock'>, budget: Pick<typeof actor, 'store'>)
  {
    const supplied = { database: Object.keys(selected), budget: Object.keys(budget) };
    assert.deepEqual(supplied, { database: ['lock'], budget: ['store'] });
    assert.equal(budget.store, store);
    coordination = selected;
    return {};
  }

  // Use the real settings expression with a synthetic writer and no stored credentials.
  const context = {
    db: database, personalDb, actor, binding: {}, profileLock, personalDispatchOptions,
  };
  runInNewContext(expression, context);
  if (!coordination) {
    throw new Error('Models did not configure personal credential coordination');
  }
  const credentials = coordination;
  const availableWithinMs = 1000;
  /** Keep the budget writer active while the other requests run. */
  async function lead()
  {
    /** Check the second account can still issue a query. */
    async function otherPersonalTool(locked: Db)
    {
      const result = await locked.query('SELECT 1 AS healthy');
      assert.deepEqual(result.rows, [{ healthy: 1 }]);
    }
    /** Read the chat database and use a second account under a strict deadline. */
    async function heldPersonalTool()
    {
      const options = { deadline: performance.now() + availableWithinMs };
      const result = await database.db.query('SELECT 1 AS healthy', [], options);
      assert.deepEqual(result.rows, [{ healthy: 1 }]);
      const lockOptions = { timeoutMs: availableWithinMs };
      await credentials.lock!('connection-stage:other-account', otherPersonalTool, lockOptions);
    }
    // Hold one profile as a failed provider request would, alongside the models leader.
    await credentials.lock!('connection-stage:unavailable-account', heldPersonalTool);
  }
  await database.db.lock!('budget-leader:test', lead);
}

it('keeps chat reads and another personal tool available while one profile holds its session',
  keepsOtherChatWorkDuringPersonalCredentialWork);

/** Check Server uses its ordinary pool for brief token renewals. */
async function serverSharesOrdinaryPoolForRenewal()
{
  const storage = await databases();
  const address = await storage.postgres();
  /** Fail this test if the database connection drops. */
  function databaseFailed(error: Error)
  {
    throw error;
  }
  const modelDb = connectProjectionDb(address, databaseFailed);
  /** Release the connections before stopping the test services. */
  async function cleanup()
  {
    await modelDb.close();
    await storage.close();
  }
  onTestFinished(cleanup);
  const source = await readFile(new URL('../../../src/main.ts', import.meta.url), 'utf8');
  const executable = stripTypeScriptTypes(source);
  const construction = /const refreshOptions\s*=\s*(\{[^;]+\});/u.exec(executable);
  assert.ok(construction?.[1]);
  const expression = construction[1];
  let coordination: Db | undefined;
  /** Observe the database passed to the renewal service. */
  function personalOAuthRefresh(options: Pick<typeof modelDb, 'db'>)
  {
    coordination = options.db;
  }
  const context = { chat: { store: {}, binding: {} }, modelDb,
    connectionCustody: {}, oauthFile: '', oauthConfigurationFromFile, personalOAuthRefresh };
  /** Leave real account configuration untouched. */
  function oauthConfigurationFromFile()
  {
    return undefined;
  }
  runInNewContext(`personalOAuthRefresh(${expression})`, context);
  if (!coordination) {
    throw new Error('Server did not configure personal credential coordination');
  }
  assert.equal(coordination, modelDb.db);
}
it('shares the ordinary server pool for short OAuth renewal locks',
  serverSharesOrdinaryPoolForRenewal);
