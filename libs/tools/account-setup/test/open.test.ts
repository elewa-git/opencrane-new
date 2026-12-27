/** @file Check the exact account operations Server receives before it registers a route. */

import assert from 'node:assert/strict';
import { afterEach, it, onTestFinished, vi } from 'vitest';

import { natsFixture } from '@opencrane/event-store/testing';
import { connectionCustody } from '@opencrane/secrets/connection-custody';
import * as mounted from '@opencrane/secrets/connection-custody-file';
import { renewalStore } from '@opencrane/tools-accounts/personal/setup';

import { openAccountSetup } from '../src/open.ts';

const filename = '/unused';
const purpose = 'personal' as const;
const account = {
  siloId: 'silo-a', userId: 'member', serverId: 'tool', connectionId: 'installed',
  profileId: 'profile', purpose, generation: 1, endpointDigest: 'a'.repeat(64),
  operationId: 'operation', expectedSequence: 0, appendUntil: Date.now(),
};

/** Discard every test double before another installation opens the store. */
function restore()
{
  vi.restoreAllMocks();
}
afterEach(restore);

/** Check that absence disables the service and a damaged file still fails startup. */
async function unavailable()
{
  const load = vi.spyOn(mounted, 'connectionCustodyFromFile');
  load.mockResolvedValueOnce(undefined);
  assert.equal(await openAccountSetup(filename), undefined);
  const failed = new Error('Invalid installation');
  load.mockRejectedValueOnce(failed);
  await assert.rejects(openAccountSetup(filename), failed);
  assert.equal(load.mock.calls.length, 2);
}
it('distinguishes an absent mount from invalid configuration', unavailable);

/** Never read provider configuration without a selected account. */
function noProvider(): never
{
  assert.fail('No provider was selected');
}

/** Verify the actual objects and exercise the original store receiver with synthetic input. */
async function installed()
{
  const nats = await natsFixture();
  onTestFinished(nats.close.bind(nats));
  const keyring = { currentKeyId: 'test', keys: { test: Buffer.alloc(32, 7) } };
  const source = connectionCustody('http://127.0.0.1:1', 'custody', keyring, filename);
  const load = vi.spyOn(mounted, 'connectionCustodyFromFile');
  load.mockResolvedValue(source);
  const stage = vi.spyOn(source, 'stage');
  const stopped = new Error('No storage in the fixture');
  stage.mockRejectedValue(stopped);
  const read = vi.spyOn(source, 'readAccessMaterial');
  const revoke = vi.spyOn(source, 'readRevocationMaterial');
  const setup = await openAccountSetup(filename);
  assert.ok(setup);
  const keys = Reflect.ownKeys(setup);
  keys.sort();
  assert.deepEqual(keys, ['consent', 'key', 'renewal']);
  assert.deepEqual(Reflect.ownKeys(setup.key), ['stage']);
  const methods = Reflect.ownKeys(setup.consent);
  methods.sort();
  assert.deepEqual(methods, ['claimSend', 'prepareAttempt', 'readAttempt', 'recover', 'stage']);
  assert.equal(setup.key.stage, setup.consent.stage);
  const submit = setup.key.stage;
  await assert.rejects(submit(account, 'fixture'), stopped);
  assert.equal(stage.mock.contexts[0], source);
  const store = renewalStore(nats.store);
  const binding = { silo: account.siloId, storeId: 'store', authorizationModelId: 'model',
    apiUrl: 'http://127.0.0.1:1' };
  const options = { db: {}, store, binding, loadConfiguration: noProvider };
  const prepare = setup.renewal(options);
  await prepare(account.userId, account.serverId);
  for (const service of [setup, setup.key, setup.consent, setup.renewal, prepare])
  {
    assert.equal('readAccessMaterial' in service, false);
    assert.equal('readRefreshMaterial' in service, false);
    assert.equal('readRevocationMaterial' in service, false);
    assert.equal('keys' in service, false);
    assert.equal('journal' in service, false);
  }
  assert.equal(load.mock.calls.length, 1);
  assert.equal(stage.mock.calls.length, 1);
  assert.equal(read.mock.calls.length, 0);
  assert.equal(revoke.mock.calls.length, 0);
}
it('keeps the keyring, journal and generation readers private during setup and renewal', installed);
