/** @file Check what the private launcher gives a personal MCP dispatch and its renewal worker. */

import assert from 'node:assert/strict';
import { expectTypeOf, it, onTestFinished, vi } from 'vitest';

import { fixture } from '@opencrane/models/testing';
import { connectionCustody } from '@opencrane/secrets/connection-custody';
import * as mountedStore from '@opencrane/secrets/connection-custody-file';

import { personalDispatchOptions } from '../../../src/models/launch/personal-dispatch.ts';
import { AccountCommand, AccountReview, stagedKey } from '../../connections/account-examples.ts';
import { ActorId } from '../../conversations/examples.ts';

/** Keep the full credential store, database and budget writer out of the dispatch contract. */
function personalDispatchContract()
{
  type Inputs = Parameters<typeof personalDispatchOptions>;
  const coordination = expectTypeOf<keyof Inputs[0]>();
  coordination.toEqualTypeOf<'lock'>();
  const budget = expectTypeOf<keyof Inputs[1]>();
  budget.toEqualTypeOf<'store'>();
  type Options = Awaited<ReturnType<typeof personalDispatchOptions>>;
  type Dispatch = NonNullable<Options['credentialDispatch']>;
  const credential = expectTypeOf<keyof Dispatch['custody']>();
  credential.toEqualTypeOf<'readAccessMaterial'>();
  const database = expectTypeOf<keyof Dispatch['db']>();
  database.toEqualTypeOf<'lock'>();
}
it('limits the personal dispatch contract to one credential reader and a lock',
  personalDispatchContract);

const custodySetting = 'CONNECTION_CUSTODY_FILE';
const serverId = 'orders';
const isolatedTimeoutMs = 120_000;
type Settings = Awaited<ReturnType<typeof personalDispatchOptions>>;
type DispatchSettings = NonNullable<Settings['credentialDispatch']>;

/** Reject hidden store and database methods even when the declared type omits them. */
function checkDispatch(settings: DispatchSettings)
{
  const names = Object.keys(settings);
  names.sort();
  assert.deepEqual(names, ['custody', 'db', 'loadConfiguration', 'preparePersonalOAuth']);
  assert.deepEqual(Object.keys(settings.custody), ['readAccessMaterial']);
  assert.deepEqual(Object.keys(settings.db), ['lock']);
}

/** Return immediately after acquiring the isolated test database lock. */
function held()
{
  return Promise.resolve();
}

/** Exercise the real launcher with a synthetic store and no linked account to renew. */
async function personalDispatchServices()
{
  const runtime = await fixture();
  onTestFinished(runtime.close.bind(runtime));
  const keyring = { currentKeyId: 'test', keys: { test: Buffer.alloc(32, 7) } };
  const store = connectionCustody('http://127.0.0.1:1', 'custody', keyring, '/unused');
  const load = vi.spyOn(mountedStore, 'connectionCustodyFromFile');
  const read = vi.spyOn(store, 'readAccessMaterial');
  const lock = vi.spyOn(runtime.db, 'lock');
  try
  {
    vi.stubEnv(custodySetting, undefined);
    vi.stubEnv('MCP_OAUTH_CONFIGURATION_FILE', undefined);
    const { db, actor, binding } = runtime;
    const disabled = await personalDispatchOptions(db, actor, binding);
    assert.deepEqual(Object.keys(disabled), []);
    assert.equal(load.mock.calls.length, 0);
    vi.stubEnv(custodySetting, '/unused');
    load.mockResolvedValue(undefined);
    const missing = await personalDispatchOptions(db, actor, binding);
    assert.deepEqual(Object.keys(missing), []);
    load.mockResolvedValue(store);
    read.mockResolvedValue(undefined);
    const options = await personalDispatchOptions(db, actor, binding);
    const dispatch = options.credentialDispatch;
    assert.ok(dispatch?.preparePersonalOAuth && dispatch.db.lock);
    checkDispatch(dispatch);
    await dispatch.preparePersonalOAuth(ActorId.Alice, serverId);
    checkDispatch(dispatch);
    assert.equal(read.mock.calls.length, 0);
    await dispatch.db.lock('dispatch-test', held);
    assert.ok(lock.mock.contexts[0] === db);
    const generation = {
      siloId: binding.silo, userId: ActorId.Alice, serverId, connectionId: 'installed',
      profileId: AccountCommand.Profile, purpose: AccountReview.Personal, generation: 1,
      endpointDigest: 'a'.repeat(64), operationId: 'operation', expectedSequence: 0,
      appendUntil: Date.now(),
    };
    await dispatch.custody.readAccessMaterial(generation, stagedKey.identity);
    assert.equal(read.mock.calls.length, 1);
    assert.ok(read.mock.contexts[0] === store);
  }
  finally
  {
    lock.mockRestore();
    read.mockRestore();
    load.mockRestore();
    vi.unstubAllEnvs();
  }
}
it('keeps the private dispatch reader and lock separate from renewal',
  personalDispatchServices, isolatedTimeoutMs);
