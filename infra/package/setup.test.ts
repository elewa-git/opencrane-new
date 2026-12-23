import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { chmod, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { sha256Hex } from '@opencrane/events/digest';
import { setupTenant } from './setup.ts';

const privateFileOptions = { mode: 0o600 };
const removeFixtureOptions = { recursive: true, force: true };
const capturedCommandOptions = { encoding: 'utf8' as const, stdio: 'pipe' as const };

async function fixture() {
  const directory = await mkdtemp(join(tmpdir(), 'tenant-setup-'));
  await chmod(directory, 0o700);
  const valuesFile = join(directory, 'values.json');
  const settingsFile = join(directory, 'settings.json');
  const values = { exposure: { ingress: false, loadBalancer: false, funnel: false,
    public: { enabled: true, host: 'chat.example.test', tlsSecret: 'manual-tls' } } };
  const settings = { OIDC_EXPECTED_ORG_ID: 'customer-org', OIDC_ISSUER_URL: 'https://id.example.test',
    OIDC_CLIENT_ID: 'customer-app', PACKAGE_OIDC_CLIENT_SECRET_FILE: '/private/client-secret' };
  await writeFile(valuesFile, JSON.stringify(values), privateFileOptions);
  await writeFile(settingsFile, JSON.stringify(settings), privateFileOptions);
  return { directory, valuesFile, settingsFile, settings };
}

async function preparesTenant() {
  const files = await fixture();
  try {
    const result = await setupTenant(files);
    assert.equal(result.claimLink, 'https://chat.example.test/claim');
    assert.match(result.token!, /^[A-Za-z0-9_-]{43}$/u);
    const settings = JSON.parse(await readFile(files.settingsFile, 'utf8'));
    assert.equal(settings.NODE_ENV, 'production');
    assert.equal(settings.OIDC_COOKIE_SECURE, 'true');
    assert.equal(settings.OIDC_REDIRECT_URI, 'https://chat.example.test/auth/callback');
    assert.equal(settings.OIDC_POST_LOGOUT_REDIRECT_URI, 'https://chat.example.test/');
    assert.equal(settings.OIDC_EXPECTED_ORG_ID, 'customer-org');
    assert.equal(settings.OIDC_CLIENT_ID, 'customer-app');
    const record = JSON.parse(await readFile(settings.BOOTSTRAP_TOKEN_FILE, 'utf8'));
    assert.equal(record.hash, sha256Hex(result.token!));
    assert.equal(record.silo, 'dev');
    const settingsText = JSON.stringify(settings);
    const recordText = JSON.stringify(record);
    assert.equal(settingsText.includes(result.token!), false);
    assert.equal(recordText.includes(result.token!), false);
    const before = await readFile(files.settingsFile, 'utf8');
    const repeated = await setupTenant(files);
    assert.equal(repeated.token, undefined);
    assert.equal(await readFile(files.settingsFile, 'utf8'), before);
    assert.deepEqual(JSON.parse(await readFile(settings.BOOTSTRAP_TOKEN_FILE, 'utf8')), record);
  } finally {
    await rm(files.directory, removeFixtureOptions);
  }
}
test('pins customer sign-in and prints no new token on an identical rerun', preparesTenant);

for (const name of ['OIDC_EXTRA_IDENTITIES', 'DEV_OWNER_EMAIL', 'DEV_OIDC_CLIENT_SECRET',
  'OIDC_CLIENT_SECRET_ENV_VAR', 'OIDC_CLIENT_SECRET_FILE']) {
  async function refusesException() {
    const files = await fixture();
    try {
      const settings = { ...files.settings, [name]: '' };
      await writeFile(files.settingsFile, JSON.stringify(settings), privateFileOptions);
      await assert.rejects(setupTenant(files), /Public address refuses/u);
    } finally {
      await rm(files.directory, removeFixtureOptions);
    }
  }
  test(`refuses the development setting ${name}`, refusesException);
}

async function refusesChangedOrganisation() {
  const files = await fixture();
  try {
    await setupTenant(files);
    const settings = JSON.parse(await readFile(files.settingsFile, 'utf8'));
    settings.OIDC_EXPECTED_ORG_ID = 'another-org';
    await writeFile(files.settingsFile, JSON.stringify(settings), privateFileOptions);
    await assert.rejects(setupTenant(files), /changed/u);
  } finally {
    await rm(files.directory, removeFixtureOptions);
  }
}
test('refuses changing the organisation after setup', refusesChangedOrganisation);

function refusesSavedOutput() {
  function runCapturedCommand() {
    execFileSync(process.execPath, ['--experimental-strip-types', 'infra/package/setup.ts'],
      capturedCommandOptions);
  }
  assert.throws(runCapturedCommand, /private terminal/u);
}
test('refuses redirected output before reading or changing files', refusesSavedOutput);

for (const [name, value] of [['NODE_ENV', 'development'], ['OIDC_COOKIE_SECURE', 'false'],
  ['OIDC_REDIRECT_URI', 'https://another.example.test/auth/callback']]) {
  async function refusesChangedPin() {
    const files = await fixture();
    try {
      await setupTenant(files);
      const settings = JSON.parse(await readFile(files.settingsFile, 'utf8'));
      settings[name!] = value;
      await writeFile(files.settingsFile, JSON.stringify(settings), privateFileOptions);
      await assert.rejects(setupTenant(files), /changed/u);
    } finally {
      await rm(files.directory, removeFixtureOptions);
    }
  }
  test(`refuses changing ${name} after setup`, refusesChangedPin);
}

async function refusesPartialSetup() {
  const files = await fixture();
  try {
    await writeFile(join(files.directory, 'bootstrap-token.json'), 'existing record', privateFileOptions);
    await assert.rejects(setupTenant(files), /EEXIST/u);
    assert.equal(await readFile(join(files.directory, 'bootstrap-token.json'), 'utf8'), 'existing record');
  } finally {
    await rm(files.directory, removeFixtureOptions);
  }
}
test('keeps the owner credential after an interrupted setup', refusesPartialSetup);

async function printsOnceInTerminal() {
  const files = await fixture();
  const command = 'node --experimental-strip-types infra/package/setup.ts '
    + '"$TENANT_VALUES_FILE" "$TENANT_SETTINGS_FILE"';
  const environment = { ...process.env,
    TENANT_VALUES_FILE: files.valuesFile, TENANT_SETTINGS_FILE: files.settingsFile };
  const options = { encoding: 'utf8' as const, env: environment };
  try {
    const first = execFileSync('script', ['-q', '-e', '-c', command, '/dev/null'], options);
    const lines = first.split(/\r?\n/u);
    assert.equal(lines[0], 'First-owner claim link: https://chat.example.test/claim');
    assert.equal(lines[1], 'One-time owner token (enter it separately on the claim page):');
    assert.equal(/^[A-Za-z0-9_-]{43}$/u.test(lines[2] ?? ''), true);
    const second = execFileSync('script', ['-q', '-e', '-c', command, '/dev/null'], options);
    assert.equal(second.includes(lines[2]!), false);
    assert.equal(second.includes('/claim'), false);
    assert.equal(second.includes('credentials are unchanged'), true);
  } finally {
    await rm(files.directory, removeFixtureOptions);
  }
}
test('prints the link and token separately once through the terminal command', printsOnceInTerminal);

const refusalCases = [
  { kind: 'organisation', reason: 'organisation_missing', message: 'Supply OIDC_EXPECTED_ORG_ID' },
  { kind: 'permissions', reason: 'settings_file', message: 'owned mode-0600 file' },
  { kind: 'lock', reason: 'setup_running', message: 'Setup is already running' },
] as const;

function retainsOriginalCause(error: unknown) {
  return error instanceof Error && error.cause instanceof Error;
}

for (const refusal of refusalCases) {
  async function explainsRefusal() {
    const files = await fixture();
    const privateMarker = 'private-fixture-value-must-not-appear';
    const settings: Record<string, string> = { ...files.settings, OIDC_CLIENT_ID: privateMarker };
    const writeOptions = { mode: 0o600 };
    const removeOptions = { recursive: true, force: true };
    try {
      if (refusal.kind === 'organisation') {
        delete settings['OIDC_EXPECTED_ORG_ID'];
      }
      const settingsText = JSON.stringify(settings);
      await writeFile(files.settingsFile, settingsText, writeOptions);
      if (refusal.kind === 'permissions') {
        await chmod(files.settingsFile, 0o644);
      }
      if (refusal.kind === 'lock') {
        const lockFile = join(files.directory, 'tenant-setup.lock');
        await writeFile(lockFile, privateMarker, writeOptions);
      }
      await assert.rejects(setupTenant(files), retainsOriginalCause);
      const command = 'node --experimental-strip-types infra/package/setup.ts '
        + '"$TENANT_VALUES_FILE" "$TENANT_SETTINGS_FILE"';
      const environment = { ...process.env, LOG_LEVEL: 'error',
        TENANT_VALUES_FILE: files.valuesFile, TENANT_SETTINGS_FILE: files.settingsFile };
      const options = { encoding: 'utf8' as const, env: environment };
      const result = spawnSync('script', ['-q', '-e', '-c', command, '/dev/null'], options);
      assert.equal(result.status, 1);
      const output = result.stdout + result.stderr;
      assert.ok(output.includes(`"reason":"${refusal.reason}"`), output);
      assert.ok(output.includes(refusal.message), output);
      assert.ok(output.includes('"cause":'), output);
      assert.equal(output.includes(privateMarker), false);
      assert.equal(output.includes(files.directory), false);
      assert.equal(output.includes('/claim'), false);
      assert.equal(await readFile(files.settingsFile, 'utf8'), settingsText);
    } finally {
      await rm(files.directory, removeOptions);
    }
  }
  test(`explains the ${refusal.kind} refusal without private content`, explainsRefusal);
}
