/** @file Exercise installation using the gateway's private network and the silo event log. */
import Fastify from 'fastify';
import { assert, it, onTestFinished, vi } from 'vitest';

import { natsFixture } from '@opencrane/event-store/testing';
import { BudgetActor } from '@opencrane/models/budget-actor';
import { discoveryStatus, registerRemote } from '@opencrane/tools-catalogue/registration';
import type { CatalogueReference } from '@opencrane/tools-catalogue-approval/reference.types';

import { installWorker } from '../../src/discovery/install-worker.ts';
import { startToolListener } from '../../../../infra/dev-stack/private-gateway.ts';

const temporaryPort = 0;
const silo = 'test';
const target = 'mcp.example.test';
const registration = { locator: 'https://mcp.example.test/mcp' };
const refused = 'failed';
const privateAddress = 'unsafe_address';
const pollIntervalMs = 1_000;

/** Keep the loopback fixture on the test's own budget lease. */
function requireLeader()
{
  return Promise.resolve();
}

/** Check that only the gateway poller consumes a registration, even without a web server. */
async function installsOnGateway()
{
  const nats = await natsFixture();
  onTestFinished(nats.close);
  const writer = new BudgetActor(nats.store, silo);
  await writer.start();
  const saved = await registerRemote(nats.store, silo, 'admin', registration);
  const lookup = Promise.withResolvers<string>();

  /** Record the lookup and refuse the destination before a real socket can open. */
  function resolve(hostname: string)
  {
    lookup.resolve(hostname);
    return Promise.resolve([{ address: '127.0.0.1', family: 4 }]);
  }

  const options = { routes: [], requireLeader, remoteNetwork: { resolve } };
  const timers: Parameters<typeof vi.useFakeTimers>[0] = {
    toFake: ['setInterval', 'clearInterval'],
  };
  vi.useFakeTimers(timers);
  try
  {
    const prior = vi.getTimerCount();
    const listener = await startToolListener(writer, temporaryPort, options);
    try
    {
      assert.isAbove(vi.getTimerCount(), prior);
      await vi.advanceTimersByTimeAsync(pollIntervalMs);
      assert.equal(await lookup.promise, target);
    }
    finally
    {
      const closing = listener.close();
      assert.strictEqual(listener.close(), closing);
      await closing;
    }
    assert.equal(vi.getTimerCount(), prior);
    const status = await discoveryStatus(nats.store, silo, saved.serverId);
    assert.equal(status?.state, refused);
    assert.equal(status?.reason, privateAddress);
  }
  finally
  {
    vi.useRealTimers();
  }
}

it('checks registered addresses and drains outstanding installation work on close', installsOnGateway);

async function refusesBeforeLookup()
{
  const nats = await natsFixture();
  onTestFinished(nats.close);
  const app = Fastify();
  async function stop()
  {
    await app.close();
  }
  onTestFinished(stop);
  const saved = await registerRemote(nats.store, silo, 'admin', registration);
  const requests: CatalogueReference[] = [];
  const lookups: string[] = [];

  function deny(request: CatalogueReference)
  {
    requests.push(request);
    return Promise.resolve({ ...request, approved: false });
  }

  function resolve(hostname: string)
  {
    lookups.push(hostname);
    return Promise.resolve([{ address: '127.0.0.1', family: 4 }]);
  }

  const access = { approve: deny, network: { resolve } };
  const worker = installWorker(app, nats.store, silo, access);
  await app.ready();
  await worker.discover(saved.serverId);
  assert.lengthOf(requests, 1);
  assert.strictEqual(requests[0]?.serverId, saved.serverId);
  assert.strictEqual(requests[0]?.method, 'server/discover');
  assert.isEmpty(lookups);
  const status = await discoveryStatus(nats.store, silo, saved.serverId);
  assert.equal(status?.state, refused);
}

it('refuses a denied installation before looking up the registered host', refusesBeforeLookup);
