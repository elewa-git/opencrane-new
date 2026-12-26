/** @file Keep the command-only test process off installed services and away from signing keys. */

import assert from 'node:assert/strict';
import { it } from 'vitest';

import { commandSettings } from '../src/command/settings.ts';

const settings = {
  BUDGET_COMMAND_PORT: '8104',
  BUDGET_COMMAND_CA_FILE: '/test/ca.crt',
  BUDGET_COMMAND_CERT_FILE: '/test/writer.crt',
  BUDGET_COMMAND_KEY_FILE: '/test/writer.key',
  DATABASE_URL: 'postgres://127.0.0.1:5432/temporary',
  SILO_ID: 'temporary',
  NATS_URL: '127.0.0.1:4222',
  NATS_CA_FILE: '/test/nats/ca.crt',
  NATS_CERT_FILE: '/test/nats/budget.crt',
  NATS_KEY_FILE: '/test/nats/budget.key',
  NATS_NKEY_SEED_FILE: '/test/nats/budget.seed',
  NATS_INBOX_PREFIX: '_INBOX.budget',
  OPENFGA_API_URL: 'http://127.0.0.1:8000',
  OPENFGA_STORE_ID: '01ARZ3NDEKTSV4RRFFQ69G5FAV',
  OPENFGA_MODEL_ID: '01ARZ3NDEKTSV4RRFFQ69G5FAW',
  MODEL_JWKS_FILE: '/test/public.json',
  TOKEN_ISSUER: 'https://budget-command.test',
};

/** Require all four roles and reject credential substitutions before any service starts. */
function isolatedSettings()
{
  const configured = commandSettings(settings);
  assert.equal(configured.port, 8104);
  assert.equal(configured.binding.silo, 'temporary');
  const invalid: NodeJS.ProcessEnv[] = [
    { BUDGET_COMMAND_PORT: '0' },
    { BUDGET_COMMAND_PORT: '01' },
    { BUDGET_COMMAND_PORT: '65536' },
    { BUDGET_COMMAND_KEY_FILE: 'writer.key' },
    { BUDGET_COMMAND_CA_FILE: '/test/../other/ca.crt' },
    { DATABASE_URL: 'postgres://database:5432/temporary' },
    { DATABASE_URL: 'postgres://127.0.0.1:5432/temporary?host=database' },
    { NATS_URL: 'nats:4222' },
    { NATS_NKEY_SEED_FILE: '/test/nats/projection.seed' },
    { NATS_INBOX_PREFIX: '_INBOX.gateway' },
    { NATS_INBOX_PREFIX: '_INBOX.command' },
    { NATS_CERT_FILE: '/test/nats/command.crt' },
    { NATS_KEY_FILE: '/test/nats/command.key' },
    { NATS_NKEY_SEED_FILE: '/test/nats/command.seed' },
    { OPENFGA_API_URL: 'https://permissions' },
    { TOKEN_ISSUER: 'http://budget-command.test' },
    { TOKEN_SIGNING_KEY_FILE: '/test/private.pem' },
  ];
  for (const name of Object.keys(settings)) {
    const missing = { [name]: undefined };
    invalid.push(missing);
  }
  for (const changes of invalid) {
    const env = { ...settings, ...changes };
    const parse = commandSettings.bind(null, env);
    assert.throws(parse);
  }
}

it('requires every setting and refuses external services and token signing keys', isolatedSettings);
