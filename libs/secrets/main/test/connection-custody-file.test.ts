/** @file Check which credential settings allow a service to open a private connection store. */

import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { it, onTestFinished } from 'vitest';

import { connectionCustodyFromFile } from '../src/custody/connection-custody-file.ts';

/** Supply only synthetic key material. No test contacts a cluster or an MCP. */
async function mount()
{
  const prefix = join(tmpdir(), 'connection-configuration-');
  const directory = await mkdtemp(prefix);
  /** Remove the temporary mount after each independent case. */
  async function close()
  {
    const options = { recursive: true, force: true };
    await rm(directory, options);
  }
  onTestFinished(close);
  const file = join(directory, 'store.json');
  const bytes = Buffer.alloc(32, 7);
  const keys = { previous: bytes.toString('base64'), current: bytes.toString('base64') };
  const config = {
    apiUrl: 'http://127.0.0.1:8001',
    namespace: 'fixture',
    journalDirectory: directory,
    currentKeyId: 'current',
    keys,
  };
  return { directory, file, config };
}

/** Keep startup optional when the installation has no credential store. */
async function optionalMount()
{
  const { file } = await mount();
  const store = await connectionCustodyFromFile(file);
  assert.equal(store, undefined);
}
it('leaves credential storage disabled for an absent mount', optionalMount);

/** Presence of a mount must never turn a broken setting into a disabled feature. */
async function refuse(file: string, cause: string)
{
  const error = { name: 'Error', message: 'Connection custody configuration unavailable', cause };
  await assert.rejects(connectionCustodyFromFile(file), error);
}

/** Keep file contents, validation details and key names out of the startup error. */
async function brokenMount()
{
  const { directory, file, config } = await mount();
  await refuse(directory, 'Could not read the settings file');
  await writeFile(file, 'PRIVATE_UNFINISHED_DOCUMENT');
  await refuse(file, 'Could not parse the settings document');
  const samples = [
    'null',
    '[]',
    JSON.stringify({ ...config, extra: 'PRIVATE_UNEXPECTED_FIELD' }),
    JSON.stringify({ ...config, currentKeyId: 'PRIVATE_ABSENT_KEY' }),
    JSON.stringify({ ...config, namespace: 'PRIVATE_INVALID_NAMESPACE' }),
    JSON.stringify({ ...config, keys: { current: 'PRIVATE_MALFORMED_KEY' } }),
    JSON.stringify({ ...config, keys: { current: 'YQ==' } }),
  ];
  for (const sample of samples)
  {
    await writeFile(file, sample);
    await refuse(file, 'Invalid connection store settings');
  }
}
it('refuses unreadable and malformed settings with one public error', brokenMount);

/** A current and a previous key can coexist during rotation. */
async function configuredMount()
{
  const { file, config } = await mount();
  await writeFile(file, JSON.stringify(config));
  const store = await connectionCustodyFromFile(file);
  assert.ok(store);
  assert.equal(typeof store.stage, 'function');
  assert.equal(typeof store.readAccessMaterial, 'function');
}
it('opens the checked local store without a network request', configuredMount);
