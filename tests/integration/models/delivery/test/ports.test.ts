/** @file Keep independent Gateway tests on their own listeners and expose bind conflicts. */

import assert from 'node:assert/strict';
import type { ChildProcess } from 'node:child_process';
import { once } from 'node:events';
import { createServer } from 'node:net';
import { createServer as createHttpServer, type IncomingMessage, type ServerResponse }
  from 'node:http';
import { it } from 'vitest';

import { startTestGateway } from '@opencrane/models-gateway-fixture/process';
import { freePort } from '@opencrane/nats-network-fixture/ports';
import { gatewayFixture } from '@opencrane/models-gateway-fixture/delivery';

const workerRangeStart = 20_000;
const workerRangeSize = 200;
const firstOutgoingPort = 32_768;
const addressInUse = /address (?:already )?in use/iu;

/** Leave the operating system’s outgoing connections outside each worker’s test range. */
async function usesWorkerPorts()
{
  const ports = new Set<number>();
  const worker = Number(process.env['VITEST_POOL_ID'] ?? 1);
  const first = workerRangeStart + worker * workerRangeSize;
  for (let index = 0; index < 8; index++)
  {
    const port = await freePort();
    assert.ok(port >= first);
    assert.ok(port < first + workerRangeSize);
    assert.ok(port < firstOutgoingPort);
    assert.equal(ports.has(port), false);
    ports.add(port);
  }
}

it('keeps test listeners out of the outgoing connection range in each worker', usesWorkerPorts);

/** Leave the next port occupied while the allocator selects a different listener. */
async function skipsBusyPort()
{
  const previous = await freePort();
  const occupied = createServer();
  occupied.listen(previous + 1, '127.0.0.1');
  await once(occupied, 'listening');
  try
  {
    const selected = await freePort();
    assert.equal(selected, previous + 2);
  }
  finally
  {
    await occupied[Symbol.asyncDispose]();
  }
}

it('tries the next worker port when another listener already uses it', skipsBusyPort);

/** Refuse readiness requests while another server owns the probe port. */
function unavailable(_request: IncomingMessage, response: ServerResponse)
{
  response.writeHead(503);
  response.end();
}

/** Preserve the listener failure even if a different process answers the readiness probe. */
async function keepsBindFailure()
{
  const setup = await gatewayFixture();
  await setup.gateway.stop();
  const occupied = createHttpServer(unavailable);
  occupied.listen(setup.options.readinessPort, '127.0.0.1');
  await once(occupied, 'listening');
  try
  {
    await assert.rejects(startTestGateway(setup.options), addressInUse);
  }
  finally
  {
    const closed = occupied[Symbol.asyncDispose]();
    occupied.closeAllConnections();
    await closed;
  }
}

it('keeps the bind cause after the gateway readiness error', keepsBindFailure);

/** Refuse another test’s healthy listeners even when they answer both readiness probes. */
async function rejectsAnotherGateway()
{
  const setup = await gatewayFixture();
  const { options } = setup;
  const contender = {
    ...options,
    configFile: `${options.configFile}.other.json`,
    usageFile: `${options.usageFile}.other.jsonl`,
    onChildSpawn: rememberStop,
  };
  let stop: (() => Promise<void>) | undefined;

  /** Clean up only the second child so the first one stays available to the test. */
  function rememberStop(_child: ChildProcess, stopChild: () => Promise<void>)
  {
    stop = stopChild;
  }
  try
  {
    await assert.rejects(startTestGateway(contender), addressInUse);
    assert.equal(setup.gateway.healthy(), true);
  }
  finally
  {
    await stop?.();
  }
}

it('does not mistake another Gateway on the same two ports for the new child',
  rejectsAnotherGateway);
