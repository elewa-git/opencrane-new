/** @file Keep the private launcher's fallback path relative to the installation root. */
import assert from 'node:assert/strict';
import { resolve } from 'node:path';

import { it, vi } from 'vitest';

import * as grants from '@opencrane/models-chatgpt-link';

import { modelGatewayRoute, personalPlanOptions } from '../../../src/models/launch/models-route.ts';

/** Check the path without opening or creating any credential file. */
function preservesDefaultKeyLocation()
{
  const root = resolve(import.meta.dirname, '../../../../..');
  const keyFile = resolve(root, '.keys/.openai-key');
  const route = modelGatewayRoute(false, undefined, undefined);
  assert.deepEqual(route, { keyFile });
}
it('uses the installation root for a legacy key when no key path is supplied',
  preservesDefaultKeyLocation);

/** Leave an explicitly configured path alone and honour managed credentials. */
function preservesConfiguredRoute()
{
  const keyFile = '/example/configured-key';
  const configured = modelGatewayRoute(false, undefined, keyFile);
  assert.deepEqual(configured, { keyFile });
  const managed = modelGatewayRoute(true, '/example/providers', undefined);
  assert.deepEqual(managed, { managedCalls: true });
  const providerOnly = modelGatewayRoute(false, '/example/providers', undefined);
  assert.deepEqual(providerOnly, managed);
}
it('keeps explicit and managed provider routes independent from the fallback location',
  preservesConfiguredRoute);

/** Observe the chosen directory before the launcher opens the provider configuration. */
async function packagedProviderDirectory()
{
  const load = vi.spyOn(grants, 'createChatGptGrantsFromFile');
  const stopped = new Error('Stopped before reading sign-in settings');
  load.mockRejectedValue(stopped);
  try
  {
    const file = 'fixture';
    const packaged = { CHATGPT_LINK_CONFIG_FILE: file, PACKAGE_PROVIDER_MODE: '1' };
    await assert.rejects(personalPlanOptions(packaged), stopped);
    const other = { CHATGPT_LINK_CONFIG_FILE: file, PACKAGE_PROVIDER_MODE: 'true' };
    await assert.rejects(personalPlanOptions(other), stopped);
    const directory = '/var/lib/opencrane/chatgpt-secrets/keys';
    assert.deepEqual(load.mock.calls, [[file, directory, undefined], [file, undefined, undefined]]);
  }
  finally
  {
    load.mockRestore();
  }
}
it('requires the dedicated grant directory only in packaged mode', packagedProviderDirectory);
