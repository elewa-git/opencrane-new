/** @file Check what the private launcher gives a personal MCP dispatch and its renewal worker. */

import assert from 'node:assert/strict';
import { expectTypeOf, it, onTestFinished, vi } from 'vitest';

import type { EventStore } from '@opencrane/event-store/jetstream';
import { toolDispatchServices } from '@opencrane/tools-mcp-sender';
import { fixture } from '@opencrane/models-runtime-fixture';
import { connectionCustody } from '@opencrane/secrets/connection-custody';
import * as mountedStore from '@opencrane/secrets/connection-custody-file';

import * as installed from '../../../../infra/dev-stack/private-gateway.ts';
import * as listener from '../../src/tool-listener.ts';
import { personalDispatchOptions } from '../../src/credentials/personal-dispatch.ts';

/** Keep the full credential store, database and budget writer out of the dispatch contract. */
function personalDispatchContract()
{
  type Inputs = Parameters<typeof personalDispatchOptions>;
  const coordination = expectTypeOf<keyof Inputs[0]>();
  coordination.toEqualTypeOf<'lock'>();
  const budget = expectTypeOf<keyof Inputs[1]>();
  budget.toEqualTypeOf<'store'>();
  const events = expectTypeOf<Inputs[1]['store']>();
  events.toEqualTypeOf<Pick<EventStore, 'readStream' | 'head' | 'clock' | 'append'>>();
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
const account = {
  userId: 'alice',
  profileId: 'personal',
  purpose: 'personal',
  identity: { reference: 'fixture', uid: 'fixture', resourceVersion: '1' },
} as const;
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
    await dispatch.preparePersonalOAuth(account.userId, serverId);
    checkDispatch(dispatch);
    assert.equal(read.mock.calls.length, 0);
    await dispatch.db.lock('dispatch-test', held);
    assert.ok(lock.mock.contexts[0] === db);
    const generation = {
      siloId: binding.silo, userId: account.userId, serverId, connectionId: 'installed',
      profileId: account.profileId, purpose: account.purpose, generation: 1,
      endpointDigest: 'a'.repeat(64), operationId: 'operation', expectedSequence: 0,
      appendUntil: Date.now(),
    };
    await dispatch.custody.readAccessMaterial(generation, account.identity);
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

/** Refuse a public path back to the credential reader through the services supplied to Server. */
function serverOperations()
{
  const keys = Reflect.ownKeys(installed.gatewayServices);
  keys.sort();
  const expected = ['gatewayUsageReader', 'remoteCatalogueWatch', 'startGateway', 'startRelays'];
  assert.deepEqual(keys, expected);
}
it('keeps the credential loader out of the operations supplied to Server', serverOperations);

/** Stop just before opening the tool listener and inspect the real operations it received. */
async function installedReader()
{
  const runtime = await fixture();
  onTestFinished(runtime.close.bind(runtime));
  const { db, actor, binding } = runtime;
  const keyring = { currentKeyId: 'test', keys: { test: Buffer.alloc(32, 7) } };
  const store = connectionCustody('http://127.0.0.1:1', 'custody', keyring, '/unused');
  const load = vi.spyOn(mountedStore, 'connectionCustodyFromFile');
  const read = vi.spyOn(store, 'readAccessMaterial');
  const open = vi.spyOn(listener, 'startToolListener');
  const refused = new Error('Stop before opening a listener');
  open.mockRejectedValue(refused);
  const services = toolDispatchServices(actor);
  const remoteNetwork = {};
  function acknowledged()
  {
    return null;
  }

  function requireCatalogue()
  {
    return;
  }

  function childStart(): never
  {
    assert.fail('The tool listener cannot start a child');
  }

  const selected = {
    routes: [], requireLeader: held, requireCatalogue, acknowledged, remoteNetwork,
    credentialDispatch: { custody: store }, childStart, writer: actor,
  };
  try
  {
    vi.stubEnv(custodySetting, undefined);
    vi.stubEnv('MCP_OAUTH_CONFIGURATION_FILE', undefined);
    const disabled = await installed.prepareGatewayTools(db, actor, binding);
    assert.equal(load.mock.calls.length, 0);
    vi.stubEnv(custodySetting, '/unused');
    load.mockResolvedValue(store);
    const enabled = await installed.prepareGatewayTools(db, actor, binding);
    assert.equal(load.mock.calls.length, 1);
    assert.equal(open.mock.calls.length, 0);
    await assert.rejects(enabled(services, 0, selected), refused);
    await assert.rejects(disabled(services, 0, selected), refused);
    const supplied = open.mock.calls[0]?.[3];
    const unconfigured = open.mock.calls[1]?.[3];
    assert.ok(supplied?.credentialDispatch && unconfigured);
    const keys = Reflect.ownKeys(supplied);
    keys.sort();
    assert.deepEqual(keys,
      ['acknowledged', 'credentialDispatch', 'remoteNetwork', 'requireCatalogue', 'requireLeader',
        'routes']);
    assert.equal(supplied.remoteNetwork, remoteNetwork);
    assert.equal(supplied.requireLeader, held);
    assert.equal(supplied.requireCatalogue, requireCatalogue);
    assert.equal(supplied.acknowledged, acknowledged);
    assert.equal(supplied.routes, selected.routes);
    checkDispatch(supplied.credentialDispatch);
    assert.equal('credentialDispatch' in unconfigured, false);
    assert.equal('credentialDispatch' in services, false);
    assert.equal(selected.credentialDispatch.custody, store);
    assert.equal(read.mock.calls.length, 0);
    assert.equal(load.mock.calls.length, 1);
  }
  finally
  {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  }
}
it('binds a separate credential reader per lease and exposes it only to the tool listener',
  installedReader, isolatedTimeoutMs);
