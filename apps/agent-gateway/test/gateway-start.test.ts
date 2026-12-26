/** @file Test listener readiness, startup diagnostics and the last gateway usage report. */
import assert from 'node:assert/strict';
import type { ChildProcess } from 'node:child_process';
import { EventEmitter, once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import { PassThrough, type Readable } from 'node:stream';
import { setTimeout as delay } from 'node:timers/promises';

import { expect, it, vi } from 'vitest';

import { gatewayUsage } from '@opencrane/models/gateway';
import { startGateway } from '../src/main.ts';

const linuxPlatform = 'linux';
const linuxTarget = 'linux-amd64';
const macTarget = 'darwin-arm64';
const platform = process.platform === linuxPlatform ? linuxTarget : macTarget;
const reviewedBinary = resolve(`spikes/s0-1c-real-model-smoke/.tools/agentgateway-${platform}`);
const refusedProvider = 'route=default/provider-openai-test http.status=401';
/** Keep the independent wire values for a provider rejecting the gateway token. */
const providerRefusal = {
  Error: 'error',
  InvalidToken: 'jwt_failed',
} as const;
const loopback = '127.0.0.1';
const waitForTrafficMs = 10_000;
const waitForProbe = { timeout: 5000 };
const afterReadinessPollMs = 75;
const stderrAfterExitMs = 150;
const cleanup = { recursive: true, force: true };
const localRouteMissing = 404;
const probeStatuses = [200, 401, 403];

function keepsProviderJwtFailure()
{
  const observation = expect(gatewayUsage(refusedProvider));
  const refusal = { outcome: providerRefusal.Error, reason: providerRefusal.InvalidToken };
  observation.toMatchObject(refusal);
}
it('keeps provider-route JWT refusals in the gateway audit', keepsProviderJwtFailure);

function ignoresConfigurationChecks(status: number)
{
  const line = `route=default/configuration http.status=${status}`;
  assert.equal(gatewayUsage(line), undefined);
}
it.each(probeStatuses)('keeps configuration checks out of call usage (%s)',
  ignoresConfigurationChecks);

function ignoresWebTraffic(route: string)
{
  for (const status of [...probeStatuses, 503]) {
    const line = `route=default/${route} http.status=${status}`;
    assert.equal(gatewayUsage(line), undefined);
  }
}
it.each(['egress', 'egress-capability'])(
  'keeps non-metered web traffic out of model usage (%s)', ignoresWebTraffic);

/** Share the launcher's startup mode with the process mock Vitest installs first. */
function initialState()
{
  return { exitBeforeStderrDrain: false, withContext: false };
}

const mockState = vi.hoisted(initialState);

function mockGatewayChildProcess()
{
  function spawnGateway()
  {
    const child = new EventEmitter();
    const stdout = new PassThrough();
    const stderr = new PassThrough();
    function killGateway()
    {
      stdout.end();
      stderr.end();
      child.emit('close', 0);
      return true;
    }
    const status: { exitCode: number | null; signalCode: NodeJS.Signals | null } = {
      exitCode: null,
      signalCode: null,
    };
    const streams = { stdout, stderr, kill: killGateway };
    const spawned = Object.assign(child, streams, status);
    function drainStartupStderr()
    {
      if (mockState.withContext) {
        stderr.write('Error: readiness server starts\n\nCaused by:\n');
        stderr.write('    Address already in use (os error 98)\n');
        stderr.write('fixture-credential-must-stay-private');
      } else {
        stderr.write('Error: Address already in use\n');
      }
      stdout.end();
      stderr.end();
      child.emit('close', 1, null);
    }
    function exitBeforeStderrDrain()
    {
      spawned.exitCode = 1;
      child.emit('exit', 1, null);
      // Wait longer than the startup loop's 50 ms poll to expose premature errors.
      setTimeout(drainStartupStderr, stderrAfterExitMs);
    }
    if (mockState.exitBeforeStderrDrain) {
      setTimeout(exitBeforeStderrDrain, 0);
    }
    return spawned;
  }
  return { spawn: spawnGateway };
}
vi.mock('node:child_process', mockGatewayChildProcess);

/** Share the same reviewed binary and local route settings across all launch checks. */
function gatewaySettings(directory: string, port: number, readinessPort: number)
{
  return {
    binary: reviewedBinary,
    configFile: `${directory}/config.json`,
    usageFile: `${directory}/usage.jsonl`,
    keyFile: `${directory}/key`,
    port,
    readinessPort,
    decisionUrl: 'http://127.0.0.1:1',
    issuer: 'https://test.invalid',
  };
}

async function keepsSafeBindDetailsAfterStderrDrain(withContext: boolean)
{
  mockState.exitBeforeStderrDrain = true;
  mockState.withContext = withContext;
  const directory = await mkdtemp(`${tmpdir()}/gateway-start-stderr-`);
  const options = gatewaySettings(directory, 1, 1);
  try
  {
    const pending = startGateway(options);
    const status = expect(pending);
    await status.rejects.toThrow('Address already in use');
    const privateDetails = expect(pending);
    await privateDetails.rejects.not.toThrow('fixture-credential-must-stay-private');
  }
  finally
  {
    mockState.exitBeforeStderrDrain = false;
    await rm(directory, cleanup);
  }
}
it.each([false, true])('drains stderr and keeps safe bind details (context: %s)',
  keepsSafeBindDetailsAfterStderrDrain);

/** Reserve an isolated test endpoint or reopen the port that Gateway is waiting for. */
async function listen(server: Server, port = 0)
{
  server.listen(port, loopback);
  await once(server, 'listening');
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  return address.port;
}

/** Close a probe before reusing its address or removing the test files. */
async function closeProbe(server: Server)
{
  await server[Symbol.asyncDispose]();
}

async function waitsForTraffic()
{
  let checks = 0;
  let started = false;

  function ready(_request: IncomingMessage, response: ServerResponse)
  {
    checks++;
    response.end();
  }

  function rejectRoute(_request: IncomingMessage, response: ServerResponse)
  {
    response.writeHead(localRouteMissing);
    response.end();
  }

  const readiness = createServer(ready);
  const traffic = createServer(rejectRoute);
  const readinessPort = await listen(readiness);
  const port = await listen(traffic);
  await closeProbe(traffic);
  const directory = await mkdtemp(`${tmpdir()}/gateway-start-`);
  const settings = gatewaySettings(directory, port, readinessPort);

  async function start()
  {
    const gateway = await startGateway(settings);
    started = true;
    return gateway;
  }

  function readinessChecked()
  {
    assert.ok(checks > 0);
  }

  const pending = start();
  try
  {
    await vi.waitFor(readinessChecked, waitForProbe);
    await delay(afterReadinessPollMs);
    assert.equal(started, false);
    await listen(traffic, port);
    const gateway = await pending;
    assert.equal(gateway.healthy(), true);
    const response = await fetch(`http://${loopback}:${port}/`);
    assert.equal(response.status, localRouteMissing);
  }
  finally
  {
    // Release startup even when the early-return assertion fails.
    if (!traffic.listening)
      await listen(traffic, port);
    const gateway = await pending;
    await gateway.stop();
    await Promise.all([closeProbe(readiness), closeProbe(traffic)]);
    await rm(directory, cleanup);
  }
}
it('waits for the request listener even when the readiness listener is already ready',
  waitsForTraffic, waitForTrafficMs);

/** Simulate a disk error after the last health check while both output pipes are draining. */
async function rejectsFailedUsageWrite()
{
  const directory = await mkdtemp(`${tmpdir()}/gateway-final-write-`);

  /** Keep both local probes healthy until shutdown. */
  function ready(_request: IncomingMessage, response: ServerResponse)
  {
    response.end();
  }

  const reports = Promise.withResolvers<Readable>();

  /** Supply the final observation through the same pipe as a real gateway. */
  function capture(child: ChildProcess)
  {
    assert.ok(child.stdout);
    reports.resolve(child.stdout);
  }

  const listener = createServer(ready);
  const port = await listen(listener);
  try
  {
    const valid = gatewaySettings(directory, port, port);
    // The child starts normally, but no report can be appended to a directory.
    const settings = { ...valid, usageFile: directory, onChildSpawn: capture };
    const gateway = await startGateway(settings);
    const output = await reports.promise;
    output.push(`${refusedProvider}\n`);
    await assert.rejects(gateway.stop(), /Gateway usage could not be recorded/u);
  }
  finally
  {
    await closeProbe(listener);
    await rm(directory, cleanup);
  }
}
it('fails shutdown when the final usage report cannot be written', rejectsFailedUsageWrite);
