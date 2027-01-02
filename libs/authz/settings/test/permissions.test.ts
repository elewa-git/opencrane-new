/** @file Check the exact store and model that private services pass to OpenFGA. */

import assert from 'node:assert/strict';
import { it } from 'vitest';

import { permissions } from '../src/permissions.ts';

const settings = {
  SILO_ID: 'acme',
  OPENFGA_API_URL: 'https://permissions:8080',
  OPENFGA_STORE_ID: '01ARZ3NDEKTSV4RRFFQ69G5FAV',
  OPENFGA_MODEL_ID: '01ARZ3NDEKTSV4RRFFQ69G5FAW',
};

/** Match each app's requirement for a non-empty setting with no surrounding spaces. */
function required(env: NodeJS.ProcessEnv, name: string)
{
  const value = env[name];
  if (!value || value.trim() !== value)
    throw new Error(name);
  return value;
}

/** Keep the service origin, silo and both identifiers in their original roles. */
function configuredStore()
{
  const result = permissions(settings, required);
  const expected = {
    silo: 'acme',
    apiUrl: 'https://permissions:8080',
    storeId: '01ARZ3NDEKTSV4RRFFQ69G5FAV',
    authorizationModelId: '01ARZ3NDEKTSV4RRFFQ69G5FAW',
  };
  assert.deepEqual(result, expected);
}

/** Never replace a missing store with a default or accept a URL containing credentials. */
function refuseIncomplete()
{
  const changes: NodeJS.ProcessEnv[] = [
    { OPENFGA_API_URL: 'http://user@permissions' },
    { OPENFGA_API_URL: 'file:///tmp' },
    { OPENFGA_API_URL: 'https://permissions/store' },
    { OPENFGA_API_URL: 'https://permissions/?other' },
    { OPENFGA_API_URL: 'https://permissions/#other' },
    { SILO_ID: 'two silos' },
    { OPENFGA_STORE_ID: 'invalid' },
    { OPENFGA_MODEL_ID: 'invalid' },
  ];
  for (const key of Object.keys(settings)) {
    const missing = { [key]: undefined };
    changes.push(missing);
  }
  for (const change of changes) {
    const source = { ...settings, ...change };
    const read = permissions.bind(null, source, required);
    assert.throws(read);
  }
}

it('keeps each permission identifier and service address', configuredStore);
it('rejects absent, ambiguous or misdirected settings', refuseIncomplete);
