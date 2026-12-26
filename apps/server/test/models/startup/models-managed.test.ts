/** @file Check provider key handling before and after managed model calls are enabled. */

import assert from 'node:assert/strict';
import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, open, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, resolve } from 'node:path';
import { expect, it, onTestFinished } from 'vitest';

import type { StoredEvent } from '@opencrane/event-store/contract';
import { freePort } from '@opencrane/event-store/testing';
import { sha256Hex } from '@opencrane/events/digest';
import { BudgetEventType } from '@opencrane/events-fields/budget';
import { history } from '@opencrane/event-store/event-history';
import { losslessJson } from '@opencrane/events/lossless-json';

import { managedFixture, credential } from '../../../../../libs/models/main/test/managed-fixture.ts';

const processTimeoutMs = 60_000;
const exitTimeoutMs = 15_000;
const startupWait = { timeout: 15_000 };
const reloadWait = { timeout: 30_000 };
const shutdownLimitMs = 3000;
const managedRoute = '/authorize/models/managed';
const legacyAuth = 'backendAuth';
const secretPath = '.keys';
const loaded = 'loaded';
const fallbackKey = 'fallback';
const conflictingSettings = [fallbackKey, 'custody'] as const;
const fallbackRefusal = 'A fallback key file is still configured after switch-on';
const custodyRefusal = 'Provider custody is required after switch-on';
const noFile = { code: 'ENOENT' };

type Setup = Awaited<ReturnType<typeof managedFixture>>;

/** Start the private services with the selected provider credentials on isolated ports. */
async function startModels(setup: Setup, patch: NodeJS.ProcessEnv = {})
{
  await setup.stopDispatch();
  const directory = await mkdtemp(`${tmpdir()}/oc-managed-start-`);
  const jwksFile = `${directory}/jwks.json`;
  await writeFile(jwksFile, JSON.stringify(setup.identity.jwks));
  const gatewayPort = await freePort();
  const readinessPort = await freePort();
  const env = { ...process.env, ...setup.nats.env('command'),
    DATABASE_URL: setup.databaseUrl, SILO_ID: 'test',
    TOKEN_ISSUER: setup.identity.issuer, MODEL_STATE_DIR: directory,
    MODEL_JWKS_FILE: jwksFile, MODEL_DECISION_PORT: String(await freePort()),
    BUDGET_SETTLEMENT_PORT: String(await freePort()),
    GATEWAY_MAINTENANCE_PORT: String(await freePort()),
    GATEWAY_COMMAND_PORT: String(await freePort()),
    TOOL_DISPATCH_PORT: String(await freePort()),
    MODEL_GATEWAY_PORT: String(gatewayPort), MODEL_READINESS_PORT: String(readinessPort),
    MODEL_GATEWAY_CONTROL_PORT: String(await freePort()),
    AGENTGATEWAY_BINARY: setup.options.binary, MODEL_KEY_FILE: undefined,
    PROVIDER_SECRETS_DIR: `${dirname(setup.options.keyFile)}/custody`,
    MODEL_UPSTREAM: setup.options.upstream,
    OPENFGA_API_URL: setup.binding.apiUrl, OPENFGA_STORE_ID: setup.binding.storeId,
    OPENFGA_MODEL_ID: setup.binding.authorizationModelId, ...patch };
  const child = spawn(process.execPath,
    ['--experimental-strip-types', resolve('infra/dev-stack/private-services.ts')],
    { env, stdio: ['ignore', 'pipe', 'pipe'] });
  let diagnostics = '';

  /** Keep both output streams so a failed start includes the reason. */
  function capture(chunk: Buffer)
  {
    diagnostics += chunk.toString();
  }
  child.stdout.on('data', capture);
  child.stderr.on('data', capture);

  /** Stop the services before removing their temporary key and settings files. */
  async function close()
  {
    if (child.exitCode === null && child.signalCode === null) {
      child.kill('SIGTERM');
      await exited(child);
    }
    await rm(directory, { recursive: true, force: true });
  }
  onTestFinished(close);

  /** Report an early exit and require the service to accept requests. */
  async function ready()
  {
    assert.equal(child.exitCode, null, diagnostics);
    const response = await fetch(`http://127.0.0.1:${readinessPort}/healthz/ready`);
    assert.equal(response.status, 200);
  }

  /** Send a request carrying a caller key the gateway must discard. */
  async function call()
  {
    const headers = { ...setup.headers, 'x-provider-key': 'caller-supplied-canary' };
    const body = { model: 'gpt-6-luna', input: 'Say OK.'.repeat(150),
      max_output_tokens: 128, stream: true, store: false };
    const request = { method: 'POST', headers, body: JSON.stringify(body) };
    return fetch(`http://127.0.0.1:${gatewayPort}/v1/responses`, request);
  }

  /** Read the configuration produced by the running gateway worker. */
  async function config()
  {
    return readFile(`${directory}/gateway.json`, 'utf8');
  }

  /** Expose messages added since the last readiness check. */
  function readDiagnostics()
  {
    return diagnostics;
  }
  return { child, ready, call, config, diagnostics: readDiagnostics, directory };
}

/** Wait only while the private process is still running. */
async function exited(child: ChildProcess)
{
  if (child.exitCode !== null || child.signalCode !== null)
    return;
  const options = { signal: AbortSignal.timeout(exitTimeoutMs) };
  await once(child, 'exit', options);
}

/** Identify the event that holds money for a model call. */
function reservation(row: StoredEvent)
{
  return row.event.type === BudgetEventType.Reserved;
}

/** Verify a worker reload keeps managed authorisation and never exposes the key. */
async function startsManaged()
{
  const setup = await managedFixture();
  const process = await startModels(setup);
  const readiness = expect.poll(process.ready, startupWait);
  await readiness.toBeUndefined();

  /** Check that the gateway requests managed authorisation without storing credentials. */
  async function assertManaged()
  {
    const config = await process.config();
    assert.ok(config.includes(managedRoute));
    assert.ok(!config.includes(legacyAuth));
    assert.ok(!config.includes(secretPath));
    assert.ok(!config.includes(setup.options.keyFile));
  }
  await assertManaged();
  // Replace the configuration through the running worker before making the checked call.
  const saved = { changeRef: 'managed-reload', generation: 1, rendererVersion: '1', members: [] };
  const data = { ...saved, recordDigest: losslessJson(JSON.stringify(saved)).digest };
  await setup.append('gateway-config-test', 'gateway.configuration_requested', data);

  /** Wait for the gateway worker to acknowledge this configuration. */
  async function delivered()
  {
    const rows = await history(setup.nats.store, 'gateway-config-test', 'test');
    const receipt = { outcome: loaded };
    assert.partialDeepStrictEqual(rows.at(-1)?.event.data, receipt);
  }
  // Allow a temporary service error to delay the worker while still requiring its loaded receipt.
  const reload = expect.poll(delivered, reloadWait);
  await reload.toBeUndefined();
  await assertManaged();
  const response = await process.call();
  assert.equal(response.status, 200);
  const reply = await response.text();
  assert.ok(!reply.includes(credential));
  const expected = sha256Hex(`Bearer ${credential}`);
  assert.equal(setup.providerAuthHash(), expected);
  const headers = setup.providerHeaders();
  assert.ok(!headers.includes('x-provider-key'));
  assert.equal(setup.received(), 1);
  const log = process.diagnostics();
  assert.ok(!log.includes(credential));
  assert.ok(!log.includes(setup.options.keyFile));
  const rows = await history(setup.nats.store, 'budget-test', 'test');
  const reservations = rows.filter(reservation);
  assert.equal(reservations.length, 1);
}
it('starts managed without a static key and keeps it through a worker reload', startsManaged, processTimeoutMs);

/** Reject incompatible key settings before writing any gateway configuration. */
async function refusesConfiguration(problem: typeof conflictingSettings[number])
{
  const setup = await managedFixture();
  const patch = problem === fallbackKey
    ? { MODEL_KEY_FILE: setup.options.keyFile } : { PROVIDER_SECRETS_DIR: undefined };
  const process = await startModels(setup, patch);
  await exited(process.child);
  assert.equal(process.child.exitCode, 1);
  const reason = problem === fallbackKey ? fallbackRefusal : custodyRefusal;
  const log = process.diagnostics();
  assert.ok(log.includes(reason));
  assert.ok(!log.includes(setup.options.keyFile));
  await assert.rejects(process.config(), noFile);
  assert.equal(setup.received(), 0);
}
it.each(conflictingSettings)('refuses startup with %s configuration',
  refusesConfiguration, processTimeoutMs);

/** Recover saved settings without making a call or reserving money. */
async function replaysWithoutCustody()
{
  const setup = await managedFixture();
  const missing = `${dirname(setup.options.keyFile)}/missing-custody`;
  const process = await startModels(setup, { PROVIDER_SECRETS_DIR: missing });
  const readiness = expect.poll(process.ready, startupWait);
  await readiness.toBeUndefined();
  const rows = await history(setup.nats.store, 'budget-test', 'test');
  const reservations = rows.filter(reservation);
  assert.equal(reservations.length, 0);
  const decisions = await history(setup.nats.store, 'decision-*', 'test');
  assert.equal(decisions.length, 0);
  assert.equal(setup.received(), 0);
  await assert.rejects(readFile(missing), noFile);
  const log = process.diagnostics();
  assert.ok(!log.includes(missing));
}
it('restarts ready with absent custody and creates no call or hold', replaysWithoutCustody, processTimeoutMs);

/** Refuse legacy credentials once the recorded switch takes effect. */
async function stopsLegacy()
{
  const setup = await managedFixture('marker');
  setup.headers['x-turn-token'] = await setup.sign(setup.t, 'decision-service');
  const process = await startModels(setup, { MODEL_KEY_FILE: setup.options.keyFile });
  const readiness = expect.poll(process.ready, startupWait);
  await readiness.toBeUndefined();
  const gatewayConfig = await process.config();
  assert.ok(gatewayConfig.includes(legacyAuth));
  const enabled = { providerId: 'primary', revision: 3, changedBy: 'alice',
    expectedProviderSequence: 0 };
  await setup.append('budget-test', 'provider.managed_calls_enabled', enabled);
  const started = performance.now();
  await exited(process.child);
  assert.ok(performance.now() - started < shutdownLimitMs);
  assert.equal(process.child.exitCode, 1);

  const managedProcess = await startModels(setup);

  /** Wait for the replacement process to serve the managed route. */
  async function managedModeReady()
  {
    await managedProcess.ready();
    const config = await managedProcess.config();
    assert.ok(config.includes(managedRoute));
  }
  // Wait for the new process to serve managed calls. The old gateway returns 503 while it drains.
  const switchOver = expect.poll(managedModeReady, startupWait);
  await switchOver.toBeUndefined();
  const response = await managedProcess.call();
  assert.equal(response.status, 403);
  await response.text();
  assert.equal(setup.received(), 0);
}
it('stops a legacy process after switch-on and refuses its legacy call', stopsLegacy, processTimeoutMs);

/** Pause NATS after replay and refuse startup without a confirmed key mode. */
async function refusesUnreadableMode()
{
  const setup = await managedFixture();
  const directory = dirname(setup.options.keyFile);
  const fifo = `${directory}/startup-barrier`;
  execFileSync('mkfifo', [fifo]);
  const process = await startModels(setup, { TOKEN_SIGNING_KEY_FILE: fifo });
  // Wait for budget replay to finish and signing-file loading to begin.
  const writer = await open(fifo, 'w');
  setup.nats.pauseResponses(true);
  try {
    await writer.writeFile(await readFile(`${directory}/issuer.pem`));
    await writer.close();
    await exited(process.child);
    assert.equal(process.child.exitCode, 1);
    await assert.rejects(process.config(), noFile);
    assert.equal(setup.received(), 0);
  } finally {
    setup.nats.pauseResponses(false);
  }
}
it('refuses startup when the recorded mode cannot be read', refusesUnreadableMode, processTimeoutMs);

/** Admit the request only once the enabling event has been recorded. */
async function startsBeforeSwitchOn()
{
  const setup = await managedFixture('marker');
  const process = await startModels(setup);
  const readiness = expect.poll(process.ready, startupWait);
  await readiness.toBeUndefined();
  const config = await process.config();
  assert.ok(config.includes(managedRoute));
  assert.ok(!config.includes(legacyAuth));
  assert.ok(!config.includes(secretPath));
  const before = await process.call();
  assert.equal(before.status, 403);
  await before.text();
  assert.equal(setup.received(), 0);
  await setup.append('budget-test', 'provider.managed_calls_enabled', {
    providerId: 'primary', revision: 3, changedBy: 'alice', expectedProviderSequence: 0,
  });
  const after = await process.call();
  assert.equal(after.status, 200);
  await after.text();
  assert.equal(setup.received(), 1);
  await process.ready();
  assert.equal(process.child.exitCode, null);
  const log = process.diagnostics();
  assert.ok(!log.includes(credential));
}
it('starts with custody before switch-on and admits only the later managed turn',
  startsBeforeSwitchOn, processTimeoutMs);

/** Refuse a missing credential without revealing its name or making a reservation. */
async function missingKeyRefusesWithoutSpending()
{
  const setup = await managedFixture('custody');
  const process = await startModels(setup);
  const readiness = expect.poll(process.ready, startupWait);
  await readiness.toBeUndefined();
  const response = await process.call();
  assert.equal(response.status, 403);
  const message = await response.text();
  assert.ok(!message.includes(credential));
  assert.ok(!message.includes(setup.reference));
  assert.equal(setup.received(), 0);
  const rows = await history(setup.nats.store, 'budget-test', 'test');
  const reservations = rows.filter(reservation);
  assert.equal(reservations.length, 0);
  const log = process.diagnostics();
  assert.ok(!log.includes(credential));
}
it('a missing saved key refuses the call before provider contact or reservation',
  missingKeyRefusesWithoutSpending, processTimeoutMs);
