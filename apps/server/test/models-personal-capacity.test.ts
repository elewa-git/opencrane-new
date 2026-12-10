import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';
import { databases } from '@opencrane/authz/testing';
import { connectProjectionDb, type Db } from '@opencrane/projections';
import { expect, it, onTestFinished } from 'vitest';

async function keepsOtherChatWorkDuringPersonalCredentialWork() {
  const storage = await databases();
  const address = await storage.postgres();
  function databaseFailed(error: Error) {
    throw error;
  }
  const database = connectProjectionDb(address, databaseFailed);
  const personalDb = connectProjectionDb(address, databaseFailed);
  async function cleanup() {
    await Promise.all([database.close(), personalDb.close()]);
    await storage.close();
  }
  onTestFinished(cleanup);
  const source = await readFile(new URL('../src/models-main.ts', import.meta.url), 'utf8');
  const construction = /const credentialOptions = await (personalDispatchOptions\([^;]+\));/u
    .exec(source);
  expect(construction).not.toBeNull();
  let coordination: Db | undefined;
  function personalDispatchOptions(selected: Db) {
    coordination = selected;
    return {};
  }
  // Select the same database as the real models entrypoint, without loading credentials.
  const context = { db: database, personalDb, actor: {}, binding: {}, personalDispatchOptions };
  runInNewContext(construction![1]!, context);
  if (!coordination) {
    throw new Error('Models did not configure personal credential coordination');
  }
  const credentials = coordination;
  async function lead() {
    async function otherPersonalTool(locked: Db) {
      const result = await locked.query('SELECT 1 AS healthy');
      expect(result.rows).toEqual([{ healthy: 1 }]);
    }
    async function heldPersonalTool() {
      const options = { deadline: performance.now() + 1000 };
      const result = await database.db.query('SELECT 1 AS healthy', [], options);
      expect(result.rows).toEqual([{ healthy: 1 }]);
      const lockOptions = { timeoutMs: 1000 };
      await credentials.lock!('connection-stage:other-account', otherPersonalTool, lockOptions);
    }
    // Hold one profile as a failed provider request would, alongside the models leader.
    await credentials.lock!('connection-stage:unavailable-account', heldPersonalTool);
  }
  await database.db.lock!('budget-leader:test', lead);
}

it('keeps chat reads and another personal tool available while one profile holds its session',
  keepsOtherChatWorkDuringPersonalCredentialWork);

async function serverReadsSurviveTwoPersonalRenewals() {
  const storage = await databases();
  const address = await storage.postgres();
  function databaseFailed(error: Error) {
    throw error;
  }
  const modelDb = connectProjectionDb(address, databaseFailed);
  const personalDb = connectProjectionDb(address, databaseFailed);
  async function cleanup() {
    await Promise.all([modelDb.close(), personalDb.close()]);
    await storage.close();
  }
  onTestFinished(cleanup);
  const source = await readFile(new URL('../src/main.ts', import.meta.url), 'utf8');
  const construction = /const refreshOptions = (\{[^;]+\});/u.exec(source);
  expect(construction).not.toBeNull();
  let coordination: Db | undefined;
  function personalOAuthRefresh(options: { db: Db }) {
    coordination = options.db;
  }
  const context = { chat: { store: {}, binding: {} }, modelDb, personalDb,
    connectionCustody: {}, oauthFile: '', oauthConfigurationFromFile, personalOAuthRefresh };
  function oauthConfigurationFromFile() {
    return undefined;
  }
  runInNewContext(`personalOAuthRefresh(${construction![1]!})`, context);
  if (!coordination) {
    throw new Error('Server did not configure personal credential coordination');
  }
  const credentials = coordination;
  async function firstProviderWait() {
    async function secondProviderWait() {
      const queryOptions = { deadline: performance.now() + 1000 };
      const result = await modelDb.db.query('SELECT 1 AS healthy', [], queryOptions);
      expect(result.rows).toEqual([{ healthy: 1 }]);
    }
    // Hold different members' sessions together, as two unfinished provider requests do.
    await credentials.lock!('connection-stage:second-member', secondProviderWait);
  }
  await credentials.lock!('connection-stage:first-member', firstProviderWait);
}
it('keeps server reads available while two different members wait for OAuth renewal',
  serverReadsSurviveTwoPersonalRenewals);
