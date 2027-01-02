/** @file Check private service startup, budget replay, gateway recovery and failed usage ingestion. */

import assert from 'node:assert/strict';
import { execFile, spawn, type ChildProcess } from 'node:child_process';
import { promisify } from 'node:util';
import { existsSync } from 'node:fs';
import { appendFile, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { randomUUID, generateKeyPairSync } from 'node:crypto';
import { once } from 'node:events';
import { createServer as createHttpServer } from 'node:http';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { expect, it } from 'vitest';
import { z } from 'zod';

import type { StoredEvent } from '@opencrane/event-store/contract';
import { freePort } from '@opencrane/nats-network-fixture/ports';
import { natsFixture } from '@opencrane/nats-broker-fixture';
import { ObservationOutcome } from '@opencrane/events-effects/values';
import { BudgetEventType, BudgetScope } from '@opencrane/events-fields/budget';
import { publicationDigest } from '@opencrane/tools-review/publication';
import { databases, until } from '@opencrane/authz-fixture';
import { BudgetActor } from '@opencrane/budgets-actor';
import { envelope } from '@opencrane/event-store/model-event';
import { history } from '@opencrane/event-store/event-history';
import { chatCommand } from '@opencrane/conversations-writes';
import { turnCommand } from '@opencrane/computers-lifecycle/turns';
import { tokenIssuer } from '@opencrane/auth-tokens';

import {
  AccessRole, AssistantKind, SigningFormat, WorkStatus,
} from '../../conversations/examples.ts';

const processTimeoutMs = 60_000;
const startupAttempts = 300;
const usageAttempts = 100;
const retryDelayMs = 100;
const exitTimeoutMs = 5000;
const reconnectTimeoutMs = 20_000;
const routeTimeoutMs = 2000;
const publicationWait = { timeout: 10_000 };
const loaded = 'loaded';
const securityAlert = 'security.alert_raised';
const processReceipt = z.object({ processRef: z.string() });

const modelsMain = resolve('infra/dev-stack/private-services.ts');
const agentgateway = resolve('spikes/s0-1c-real-model-smoke/.tools/agentgateway-linux-amd64');

/** Issue the same P-256 key format for each private service launch. */
function createSigningKey()
{
  const options = {
    namedCurve: 'P-256',
    privateKeyEncoding: { type: SigningFormat.Private, format: 'pem' },
    publicKeyEncoding: { type: SigningFormat.Public, format: 'pem' },
  } as const;
  return generateKeyPairSync('ec', options);
}

/** Exercise the private ports before pausing the writer's connection to NATS. */
async function survivesSlowReply()
{
  const nats = await natsFixture();
  const dbs = await databases();
  const fixture = await runningModelsFixture(nats, await dbs.postgres());
  const laterUsageId = randomUUID();
  try {
    const directory = await stat(`${fixture.directory}/egress`);
    assert.equal(directory.mode & 0o777, 0o700);
    await waitForUsageEvent(nats.store, fixture.initialUsageId);
    const invalidCharge = { method: 'POST', body: '{}' };
    const budget = await fetch(`http://127.0.0.1:${fixture.settlementPort}/settle`, invalidCharge);
    assert.equal(budget.status, 403);
    const approver = await fetch(`http://127.0.0.1:${fixture.decisionPort}/settle`, invalidCharge);
    assert.equal(approver.status, 404);
    const maintenance = `http://127.0.0.1:${fixture.maintenancePort}`;
    const invalidNight = await fetch(maintenance + '/maintenance/prepare', invalidCharge);
    assert.equal(invalidNight.status, 503);
    const wrongRoute = await fetch(maintenance + '/settle', invalidCharge);
    assert.equal(wrongRoute.status, 404);
    const toolUrl = `http://127.0.0.1:${fixture.dispatchPort}/dispatch/mcp/fixture/installed`;
    const tool = await fetch(toolUrl, invalidCharge);
    assert.equal(tool.status, 403);
    assert.equal(tool.headers.get('x-opencrane-decision'), 'refused');
    nats.pauseResponses(true);
    await delay(600);
    assert.equal(fixture.child.exitCode, null);
    const readiness = await fetch(`http://127.0.0.1:${fixture.readinessPort}/healthz/ready`);
    assert.equal(readiness.status, 200);
    nats.pauseResponses(false);
    await appendUsage(fixture.usageFile, { id: laterUsageId, outcome: ObservationOutcome.Error });
    await waitForUsageEvent(nats.store, laterUsageId);
    assert.equal(fixture.child.exitCode, null);
    const recovered = await fetch(`http://127.0.0.1:${fixture.readinessPort}/healthz/ready`);
    assert.equal(recovered.status, 200);
  } finally {
    nats.pauseResponses(false);
    await stopModelsFixture(fixture);
    await nats.close();
    await dbs.close();
  }
}

it('keeps running through a slow NATS reply and ingests later usage', survivesSlowReply, processTimeoutMs);

const shutdownPreload = resolve('apps/server/test/models/startup/final-usage.ts');
/** Supply independent examples of the last line a terminating Gateway can leave. */
const gatewayReport = {
  Error: 'error',
  Complete: '\n',
  Incomplete: '',
  Malformed: 'malformed\n',
} as const;

/** The shutdown preload treats a non-empty flag as the loss of its database lease. */
const writerLease = {
  Retained: '',
  Lost: '1',
} as const;
const finalReports = [
  { label: 'complete', ending: gatewayReport.Complete, lease: writerLease.Retained, accepted: true },
  { label: 'incomplete', ending: gatewayReport.Incomplete, lease: writerLease.Retained, accepted: false },
  { label: 'malformed', ending: gatewayReport.Malformed, lease: writerLease.Retained, accepted: false },
  { label: 'lease lost', ending: gatewayReport.Complete, lease: writerLease.Lost, accepted: false },
  { label: 'routine check interrupted', ending: gatewayReport.Complete,
    lease: writerLease.Retained, probe: 'succeed', accepted: true },
  { label: 'routine check failed', ending: gatewayReport.Complete,
    lease: writerLease.Retained, probe: 'fail', accepted: false },
];

/** Give the last report to the writer after SIGTERM while the gateway drains its output. */
async function checkFinalUsage(example: typeof finalReports[number])
{
  const nats = await natsFixture();
  const dbs = await databases();
  const id = randomUUID();
  const usage = JSON.stringify({ id, outcome: gatewayReport.Error });
  const report = usage + example.ending;
  const environment = {
    NODE_OPTIONS: `--import=${shutdownPreload}`,
    FINAL_GATEWAY_REPORT: report,
    LOSE_GATEWAY_LEASE: example.lease,
    FINAL_ROUTINE_PROBE: example.probe,
  };
  const fixture = await runningModelsFixture(nats, await dbs.postgres(), environment);
  try
  {
    await waitForUsageEvent(nats.store, fixture.initialUsageId);
    if (example.probe)
    {
      const marker = resolve(fixture.directory, 'routine-probe');
      function probeStarted()
      {
        return existsSync(marker);
      }
      await until(probeStarted);
    }
    fixture.child.kill('SIGTERM');
    await waitForProcessExit(fixture.child);
    const file = await readFile(fixture.usageFile, 'utf8');
    assert.ok(file.endsWith(report));
    const rows = await history(nats.store, `security-${id}`, 'test');
    if (example.accepted)
    {
      assert.equal(fixture.child.exitCode, 0);
      assert.equal(rows.length, 1);
      assert.equal(rows[0]?.event.type, securityAlert);
      return;
    }
    assert.equal(fixture.child.exitCode, 1);
    assert.equal(rows.length, 0);
  }
  finally
  {
    await stopModelsFixture(fixture);
    await nats.close();
    await dbs.close();
  }
}

it.each(finalReports)(
  'accounts for the final gateway report or fails shutdown ($label)',
  checkFinalUsage, processTimeoutMs,
);

const pollPreload = resolve('apps/server/test/models/startup/poll-lease.ts');
const lostProbe = 'probe failed|closed';

/** A failed lease probe must stop admission before expiry, even on a broker timeout. */
async function exitsAfterLostLease()
{
  const nats = await natsFixture();
  const dbs = await databases();
  const environment = { NODE_OPTIONS: `--import=${pollPreload}` };
  const fixture = await runningModelsFixture(nats, await dbs.postgres(), environment);
  try
  {
    await waitForUsageEvent(nats.store, fixture.initialUsageId);
    const keys = await fetch(`http://127.0.0.1:${fixture.decisionPort}/jwks.json`);
    assert.equal(keys.status, 200);
    await keys.body?.cancel();
    const trace = resolve(fixture.directory, 'poll-lease');
    await writeFile(trace, '');
    await waitForProcessExit(fixture.child);
    const result = await readFile(trace, 'utf8');
    assert.equal(result, lostProbe);
    assert.equal(fixture.child.exitCode, 1);
  }
  finally
  {
    await stopModelsFixture(fixture);
    await nats.close();
    await dbs.close();
  }
}

it('stops on lease loss before expiry without retrying the outage', exitsAfterLostLease,
  processTimeoutMs);

/** Reject a malformed usage line after the first valid line has reached NATS. */
async function exitsAfterMalformedUsage()
{
  const nats = await natsFixture();
  const dbs = await databases();
  const fixture = await runningModelsFixture(nats, await dbs.postgres());
  try {
    await waitForUsageEvent(nats.store, fixture.initialUsageId);
    await appendFile(fixture.usageFile, '{malformed usage line}\n');
    await waitForProcessExit(fixture.child);
    assert.equal(fixture.child.exitCode, 1);
  } finally {
    await stopModelsFixture(fixture);
    await nats.close();
    await dbs.close();
  }
}

it('stops with a non-zero exit when a usage line is malformed',
  exitsAfterMalformedUsage, processTimeoutMs);

/** Stop the process when NATS cannot recover within its reconnect window. */
async function exitsAfterLossOfNats()
{
  const nats = await natsFixture();
  const dbs = await databases();
  const fixture = await runningModelsFixture(nats, await dbs.postgres());
  try {
    await waitForUsageEvent(nats.store, fixture.initialUsageId);
    await nats.stop();
    await waitForProcessExit(fixture.child, reconnectTimeoutMs);
    assert.equal(fixture.child.exitCode, 1);
  } finally {
    await stopModelsFixture(fixture);
    await nats.close();
    await dbs.close();
  }
}

it('exits when NATS stays unavailable beyond the reconnect window',
  exitsAfterLossOfNats, processTimeoutMs);

/** Start the private services on isolated ports and wait for gateway readiness. */
async function runningModelsFixture(nats: Awaited<ReturnType<typeof natsFixture>>, databaseUrl: string,
  extraEnv: NodeJS.ProcessEnv = {})
{
  const directory = await mkdtemp(`${tmpdir()}/oc-models-retry-`);
  const key = createSigningKey();
  await writeFile(`${directory}/key.pem`, key.privateKey, { mode: 0o600 });
  const issuer = await tokenIssuer({ privateKeyPath: `${directory}/key.pem`, issuer: 'https://lifecycle.test/' });
  await writeFile(`${directory}/jwks.json`, JSON.stringify(issuer.jwks));
  const usageFile = `${directory}/usage.jsonl`;
  const initialUsageId = randomUUID();
  await appendUsage(usageFile, { id: initialUsageId, outcome: ObservationOutcome.Error });
  const decisionPort = await freePort();
  const commandPort = await freePort();
  const maintenancePort = await freePort();
  const settlementPort = await freePort();
  const dispatchPort = await freePort();
  const gatewayPort = await freePort();
  const readinessPort = await freePort();
  const controlPort = await freePort();
  const child = spawn(process.execPath, ['--experimental-strip-types', modelsMain], {
    cwd: resolve('.'),
    env: {
      ...process.env,
      ...nats.env('command'),
      DATABASE_URL: databaseUrl,
      SILO_ID: 'test',
      TOKEN_ISSUER: 'https://lifecycle.test/',
      MODEL_STATE_DIR: directory,
      MODEL_JWKS_FILE: `${directory}/jwks.json`,
      MODEL_DECISION_PORT: String(decisionPort),
      GATEWAY_COMMAND_PORT: String(commandPort),
      BUDGET_SETTLEMENT_PORT: String(settlementPort),
      GATEWAY_MAINTENANCE_PORT: String(maintenancePort),
      TOOL_DISPATCH_PORT: String(dispatchPort),
      MODEL_GATEWAY_PORT: String(gatewayPort),
      MODEL_READINESS_PORT: String(readinessPort),
      MODEL_GATEWAY_CONTROL_PORT: String(controlPort),
      AGENTGATEWAY_BINARY: agentgateway,
      MODEL_KEY_FILE: `${directory}/key.pem`,
      MODEL_UPSTREAM: '127.0.0.1:9',
      OPENFGA_API_URL: 'http://127.0.0.1:9',
      OPENFGA_STORE_ID: 'test',
      OPENFGA_MODEL_ID: 'test',
      ...extraEnv,
    },
    stdio: 'ignore',
  });
  await waitForReadiness(child, readinessPort);
  return {
    child, directory, usageFile, readinessPort, gatewayPort, controlPort, initialUsageId,
    decisionPort, settlementPort, dispatchPort, maintenancePort,
  };
}

/** Fail if the private services exit or never report readiness. */
async function waitForReadiness(child: ChildProcess, port: number)
{
  for (let attempt = 0; attempt < startupAttempts; attempt++) {
    if (child.exitCode !== null || child.signalCode !== null) {
      throw new Error(`models process exited before readiness: ${child.exitCode}`);
    }
    try {
      const response = await fetch(`http://127.0.0.1:${port}/healthz/ready`);
      if (response.status === 200)
        return;
    } catch { /* The gateway is still starting. */ }
    await delay(retryDelayMs);
  }
  throw new Error('models readiness timed out');
}

type FailedUsage = { id: string; outcome: typeof ObservationOutcome.Error };

/** Simulate the gateway adding one failed provider call to the usage log. */
async function appendUsage(file: string, usage: FailedUsage)
{
  await appendFile(file, `${JSON.stringify(usage)}\n`);
}

/** Identify the security alert that records usage without a permit. */
function isAlert(row: StoredEvent)
{
  return row.event.type === securityAlert;
}

/** Wait for the alert proving that ingestion continued after a failed request. */
async function waitForUsageEvent(store: Awaited<ReturnType<typeof natsFixture>>['store'], id: string)
{
  const subject = `security-${id}`;
  for (let attempt = 0; attempt < usageAttempts; attempt++) {
    const rows = await history(store, subject, 'test');
    if (rows.some(isAlert))
      return;
    await delay(retryDelayMs);
  }
  throw new Error('Later usage line was not ingested');
}

/** Wait for shutdown without missing a child that has already exited. */
async function waitForProcessExit(child: ChildProcess, timeoutMs = exitTimeoutMs)
{
  if (child.exitCode !== null || child.signalCode !== null)
    return;
  await Promise.race([once(child, 'exit'), delay(timeoutMs)]);
}

type ModelsProcess = Awaited<ReturnType<typeof runningModelsFixture>>;

/** Stop the test process and remove its temporary state and credentials. */
async function stopModelsFixture(fixture: ModelsProcess)
{
  if (fixture.child.exitCode === null && fixture.child.signalCode === null) {
    fixture.child.kill('SIGTERM');
    await Promise.race([once(fixture.child, 'exit'), delay(exitTimeoutMs)]);
  }
  await rm(fixture.directory, { recursive: true, force: true });
}

const runProcess = promisify(execFile);
const startupFailure = z.object({ stderr: z.string() });

/** Stop at the untrusted gateway binary and distinguish that failure from invalid issuer keys. */
async function rejectedStartup(env: NodeJS.ProcessEnv): Promise<string>
{
  try
  {
    const dispatchPort = await freePort();
    const commandPort = await freePort();
    const gatewayPort = await freePort();
    const environment = { ...env, TOOL_DISPATCH_PORT: String(dispatchPort),
      GATEWAY_COMMAND_PORT: String(commandPort),
      GATEWAY_MAINTENANCE_PORT: String(gatewayPort) };
    await runProcess(process.execPath, ['--experimental-strip-types', modelsMain], {
      timeout: 20_000, env: environment,
    });
  }
  catch (error)
  {
    const failure = startupFailure.parse(error);
    return failure.stderr;
  }
  throw new Error('An untrusted gateway unexpectedly started');
}

/** Return one event name for each step in the writer's first startup. */
function eventName(row: StoredEvent)
{
  return row.event.type;
}

// Distinguish rejection of the key from a later stop at binary verification.
const invalidKey = 'ZodError';
const untrustedGateway = 'Gateway digest mismatch';
const keyPatches = [
  undefined, { d: 'not-a-private-key' }, { alg: 'ES384' }, { crv: 'P-384' },
  { kty: 'RSA' }, { use: 'enc' },
];

/** Only a valid public signing key may let a new writer initialise its budget. */
async function checksIssuerKey(patch: typeof keyPatches[number])
{
  const nats = await natsFixture();
  const dbs = await databases();
  const directory = await mkdtemp(`${tmpdir()}/oc-models-startup-`);
  try {
    const key = createSigningKey();
    await writeFile(`${directory}/key.pem`, key.privateKey, { mode: 0o600 });
    const issuer = await tokenIssuer({ privateKeyPath: `${directory}/key.pem`, issuer: 'https://lifecycle.test/' });
    const jwks = issuer.jwks;
    function applyPatch(publicKey: typeof jwks.keys[number])
    {
      return { ...publicKey, ...patch };
    }
    const keys = jwks.keys.map(applyPatch);
    await writeFile(`${directory}/jwks.json`, JSON.stringify({ keys }));
    // Stop at binary verification, before the gateway can load any provider credential.
    await writeFile(`${directory}/gateway`, 'deliberately untrusted test binary');
    const env = { ...process.env, ...nats.env(), DATABASE_URL: await dbs.postgres(), SILO_ID: 'test',
        TOKEN_ISSUER: 'https://lifecycle.test/', MODEL_STATE_DIR: directory, MODEL_JWKS_FILE: `${directory}/jwks.json`, MODEL_DECISION_PORT: '0',
        BUDGET_SETTLEMENT_PORT: '0',
        MODEL_GATEWAY_CONTROL_PORT: '43004', MODEL_GATEWAY_PORT: '0', MODEL_READINESS_PORT: '0', AGENTGATEWAY_BINARY: `${directory}/gateway`,
        OPENFGA_API_URL: 'http://127.0.0.1:1', OPENFGA_STORE_ID: 'test', OPENFGA_MODEL_ID: 'test' };
    const result = await rejectedStartup(env);
    const expectedError = patch ? invalidKey : untrustedGateway;
    assert.ok(result.includes(expectedError));
    const entries = await history(nats.store, 'budget-test', 'test');
    const events = entries.map(eventName);
    assert.deepEqual(events, patch ? [] : ['budget.ceiling_set', 'budget.period_started']);
    if (!patch)
      assert.partialDeepStrictEqual(entries[0]?.event.data, { defaultPayingGroupId: 'installation-default' });
  } finally { await nats.close(); await dbs.close(); await rm(directory, { recursive: true, force: true }); }
}

it.each(keyPatches)(
  'starts with actual issuer public JWKS and rejects invalid key patch %j', checksIssuerKey, 40_000,
);

const startup = 'startup';
const upgradeModes = [startup, 'migration'] as const;
const defaultGroup = z.object({ defaultPayingGroupId: z.optional(z.string()) });

/** Identify an explicit payer assignment in the saved ceiling history. */
function assignsDefault(row: StoredEvent): boolean
{
  if (row.event.type !== BudgetEventType.CeilingSet)
    return false;
  const saved = defaultGroup.parse(row.event.data);
  return Boolean(saved.defaultPayingGroupId);
}

/** A repeated migration must leave existing limits intact and allow the member to start a turn. */
async function checksBudgetUpgrade(mode: typeof upgradeModes[number])
{
  const nats = await natsFixture();
  const dbs = await databases();
  const directory = await mkdtemp(`${tmpdir()}/oc-budget-upgrade-`);
  try {
    const legacy = new BudgetActor(nats.store, 'test');
    await legacy.start(3210, 45678);
    await legacy.configure({ scope: BudgetScope.PayingGroup, scopeId: 'sales', ceilingCents: 1234, setBy: 'owner' });
    await legacy.configure({ scope: BudgetScope.Assistant, scopeId: 'personal', ceilingCents: 2345, setBy: 'owner' });
    const key = createSigningKey();
    await writeFile(`${directory}/key.pem`, key.privateKey, { mode: 0o600 });
    const issuer = await tokenIssuer({ privateKeyPath: `${directory}/key.pem`, issuer: 'https://lifecycle.test/' });
    await writeFile(`${directory}/jwks.json`, JSON.stringify(issuer.jwks));
    await writeFile(`${directory}/gateway`, 'deliberately untrusted test binary');
    const env = { ...process.env, ...nats.env(), DATABASE_URL: await dbs.postgres(), SILO_ID: 'test',
      TOKEN_ISSUER: 'https://lifecycle.test/', MODEL_STATE_DIR: directory, MODEL_JWKS_FILE: `${directory}/jwks.json`, MODEL_DECISION_PORT: '0',
      BUDGET_SETTLEMENT_PORT: '0',
      MODEL_GATEWAY_CONTROL_PORT: '43004', MODEL_GATEWAY_PORT: '0', MODEL_READINESS_PORT: '0', AGENTGATEWAY_BINARY: `${directory}/gateway`,
      DEFAULT_PAYING_GROUP_ID: 'installation-default',
      OPENFGA_API_URL: 'http://127.0.0.1:1', OPENFGA_STORE_ID: 'test', OPENFGA_MODEL_ID: 'test' };
    for (let restart = 0; restart < 2; restart++) {
      if (mode === startup) {
        const result = await rejectedStartup(env);
        assert.ok(result.includes(untrustedGateway));
      }
      else
      {
        const migrate = resolve('apps/ops/src/migrations/migrate-budget-default.ts');
        await runProcess(process.execPath, ['--experimental-strip-types', migrate], { timeout: 20_000, env });
      }
    }
    const recovered = new BudgetActor(nats.store, 'test');
    await recovered.start(2000, 20000, 'different-installation-default');
    assert.partialDeepStrictEqual(recovered.state, { dailyCeilingCents: 3210, ceilingCents: 45678,
      defaultPayingGroupId: 'installation-default', ceilings: legacy.state.ceilings });
    const changes = await history(nats.store, 'budget-test', 'test');
    const defaults = changes.filter(assignsDefault);
    assert.equal(defaults.length, 1);
    const joined = envelope('test', 'member-alice', 'member.joined', {
      memberId: 'alice', email: 'alice@example.test', displayName: 'Alice',
      role: AccessRole.Member, invitationId: 'invite-alice',
    });
    await nats.seed([joined]);
    await nats.store.append({ expectedSequence: 0, event: envelope('test', 'assistant-personal', 'assistant.created', { assistantId: 'personal', ownerId: 'alice', kind: AssistantKind.Personal }) });
    await nats.store.append({ expectedSequence: 0, event: envelope('test', 'computer-personal', 'computer.ready', { assistantId: 'personal', computerId: 'personal', generation: 1 }) });

    await chatCommand(nats.store, { silo: 'test', memberId: 'alice' }, { id: 'create-chat', conversationId: 'chat', assistantId: 'personal' });
    await chatCommand(nats.store, { silo: 'test', memberId: 'alice' }, { id: 'message', conversationId: 'chat', text: 'Hello' });
    const turn = await turnCommand(nats.store, { silo: 'test', assistantId: 'personal', computerId: 'personal' },
      { conversationId: 'chat', turnId: 'message', threadId: 'thread', status: WorkStatus.Started });
    assert.partialDeepStrictEqual(turn, { payingGroupId: 'installation-default' });
  } finally { await nats.close(); await dbs.close(); await rm(directory, { recursive: true, force: true }); }
}

it.each(upgradeModes)(
  'upgrades an existing budget through %s without changing ceilings and admits personal chat',
  checksBudgetUpgrade, 40_000,
);

/** Check two restarts reload only the latest recorded tool configuration. */
async function restartsLatestWithoutStartupTools()
{
  const nats = await natsFixture();
  const dbs = await databases();
  let requests = 0;

  /** Count any traffic that unexpectedly reaches the startup route. */
  function record(_request: import('node:http').IncomingMessage,
    response: import('node:http').ServerResponse)
  {
    requests += 1;
    response.end('{}');
  }
  const upstream = createHttpServer(record);
  upstream.listen(0, '127.0.0.1');
  await once(upstream, 'listening');
  const address = upstream.address();
  if (!address || typeof address === 'string')
    throw new Error('No upstream port');
  const canary = { serverId: 'canary', connectionId: 'installed',
    upstream: `127.0.0.1:${address.port}`, generation: 'canary',
    revisionHeader: 'x-opencrane-mcp-revision' };
  const env = { MODEL_MCP_ROUTES: JSON.stringify([canary]) };
  const databaseUrl = await dbs.postgres();
  const identities = new Set<string>();
  try {
    for (const generation of [1, 2]) {
      const saved = { changeRef: `change-${generation}`, generation,
        rendererVersion: '1', members: [] };
      const data = { ...saved, recordDigest: publicationDigest(saved) };
      await nats.seed([envelope('test', 'gateway-config-test',
        'gateway.configuration_requested', data)]);
    }
    for (let restart = 0; restart < 2; restart++) {
      const fixture = await runningModelsFixture(nats, databaseUrl, env);
      try {
        const response = await fetch(`http://127.0.0.1:${fixture.gatewayPort}/mcp/canary/installed`,
          { method: 'POST', signal: AbortSignal.timeout(routeTimeoutMs) });
        assert.equal(response.status, 404);

        /** Require a fresh receipt for the most recent generation on each restart. */
        async function observed()
        {
          const rows = await history(nats.store, 'gateway-config-test', 'test');
          assert.equal(rows.length, 3 + restart);
          const last = rows.at(-1);
          assert.ok(last);
          const receipt = { generation: 2, outcome: loaded };
          assert.partialDeepStrictEqual(last.event.data, receipt);
          const data = processReceipt.parse(last.event.data);
          identities.add(data.processRef);
        }
        const replay = expect.poll(observed, publicationWait);
        await replay.toBeUndefined();
      } finally {
        await stopModelsFixture(fixture);
      }
    }
    assert.equal(identities.size, 2);
    assert.equal(requests, 0);
  } finally {
    upstream.close();
    upstream.closeAllConnections();
    await nats.close();
    await dbs.close();
  }
}
it('re-delivers only the latest saved generation after restart and ignores startup MCP routes',
  restartsLatestWithoutStartupTools, 40_000);
