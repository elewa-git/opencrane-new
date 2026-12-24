/** @file Check configuration failures before the Admin process can open any connections. */
import { assert, it } from 'vitest';

import { testAuthConfig } from '@opencrane/auth/testing/fixtures';

import { adminSettings } from '../src/settings.ts';

const auth = testAuthConfig();
const local = {
  OIDC_COOKIE_SECRET: auth.cookieSecret,
  OIDC_REDIRECT_URI: auth.redirectUri,
  OIDC_ISSUER_URL: auth.issuerUrl,
  OIDC_CLIENT_ID: auth.clientId,
  OIDC_EXPECTED_ORG_ID: 'org-acme',
  OPENFGA_API_URL: 'http://127.0.0.1:8080',
  OPENFGA_MODEL_ID: 'model',
  OPENFGA_STORE_ID: 'store',
  DATABASE_URL: 'postgres://127.0.0.1/projections',
  SILO_ID: 'test',
  PORT: '10001',
};

/** A misspelt restore switch must never enable changes by accident. */
function checksRecovery()
{
  const regular = adminSettings(local);
  assert.isFalse(regular.readOnly);
  assert.equal(regular.port, 10001);
  const readOnly = { ...local, PILOT_RESTORE_READ_ONLY: 'true' };
  const settings = adminSettings(readOnly);
  assert.isTrue(settings.readOnly);
}

/** The host must explicitly identify its organisation, silo and private listener. */
function rejectsSetting(pair: [string, string])
{
  const [key, badValue] = pair;
  const invalid = { ...local, [key]: badValue };

  /** Read the settings exactly as the service does at startup. */
  function load()
  {
    adminSettings(invalid);
  }
  assert.throws(load);
}

const invalidSettings: [string, string][] = [
  ['PORT', ''], ['PORT', '1.2'], ['PORT', '-1'], ['PORT', '65536'],
  ['SILO_ID', ' '], ['OIDC_EXPECTED_ORG_ID', ''], ['OPENFGA_STORE_ID', ''],
  ['OPENFGA_MODEL_ID', ''], ['OPENFGA_API_URL', ''], ['DATABASE_URL', ''],
  ['PILOT_RESTORE_READ_ONLY', 'yes'],
];
it('keeps the recovery setting separate from the listener port', checksRecovery);
it.for(invalidSettings)('refuses invalid %s (%s)', rejectsSetting);
