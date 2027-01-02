import { rejects } from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

import { assert, it, onTestFinished, vi } from 'vitest';
import { ZodError } from 'zod';

import { discoverInventory } from '@opencrane/agents-catalogue/discover';
import { envelope } from '@opencrane/event-store/model-event';
import { natsFixture } from '@opencrane/nats-broker-fixture';
import type { EventPayload } from '@opencrane/events-definitions/types';
import { cataloguePermission } from '@opencrane/tools-catalogue-approval/decision';
import type { CatalogueReference } from '@opencrane/tools-catalogue-approval/reference.types';

const wire = {
  Remote: 'remote',
  Hosted: 'hosted',
  Silo: 'test',
  Server: 'service',
  Admin: 'admin',
  Registered: 'mcp.server_registered',
  Rejected: 'mcp.server_rejected',
  Discovered: 'mcp.server_discovered',
  Unpublished: 'mcp.server_unpublished',
  Appended: 'appended',
  Install: 'catalogue.install.v1',
  Refresh: 'catalogue.refresh.v1',
  Discover: 'server/discover',
  List: 'tools/list',
  None: 'none',
  Personal: 'personal',
  Company: 'company',
  Complete: 'complete',
  Public: 'public',
  Schema: 'object',
  Refusal: 'ssrf_guard_failed',
} as const;
const locator = 'https://catalogue.example.test/mcp';
const registration = { kind: wire.Remote, locator, registeredBy: wire.Admin };
const imageDigest = 'b'.repeat(64);
const hosted = {
  kind: wire.Hosted,
  locator: 'registry.example.test/hosted@sha256:' + imageDigest,
  registeredBy: wire.Admin,
};

function checkPage(method: string)
{
  const cache = { resultType: wire.Complete, ttlMs: 300_000, cacheScope: wire.Public };
  const discovery = {
    ...cache,
    supportedVersions: ['2026-07-28'],
    capabilities: { tools: {} },
    _meta: { 'io.modelcontextprotocol/serverInfo': { name: 'Fixture', version: '1' } },
  };
  const tools = [{ name: 'read', inputSchema: { type: wire.Schema } }];
  const result = method === wire.Discover ? discovery : { ...cache, tools };
  return Promise.resolve(JSON.stringify(result));
}

async function registered(
  serverId: string = wire.Server,
  source: typeof registration | typeof hosted = registration,
)
{
  const nats = await natsFixture();
  onTestFinished(nats.close);
  const store = nats.store;
  const subject = `mcp-${serverId}`;
  const decide = cataloguePermission(store, wire.Silo);

  async function record(type: string, data: EventPayload)
  {
    const event = envelope(wire.Silo, subject, type, data);
    const expectedSequence = await store.head(subject);
    const result = await store.append({ event, expectedSequence });
    if (result.status !== wire.Appended)
      throw new Error('Test event was refused');
    return { event, sequence: result.sequence };
  }

  const saved = await record(wire.Registered, { serverId, ...source });
  const install: CatalogueReference = {
    requestId: randomUUID(),
    operation: wire.Install,
    method: wire.Discover,
    silo: wire.Silo,
    serverId,
    registrationId: saved.event.id,
    registrationSequence: saved.sequence,
    policyRevision: saved.sequence,
  };

  async function capture(accountMode: string): Promise<CatalogueReference>
  {
    const inventory = await discoverInventory(checkPage);
    const result = await record(wire.Discovered, {
      ...inventory,
      serverId,
      connectionId: 'installed',
      accountMode,
      checkedAt: '2020-01-01T00:00:00.000Z',
      expiresAt: '2020-01-01T00:05:00.000Z',
    });
    return {
      ...install,
      operation: wire.Refresh,
      requestId: randomUUID(),
      policyRevision: result.sequence,
    };
  }

  return { store, subject, decide, install, capture, record };
}

function nextPage(attempt: CatalogueReference): CatalogueReference
{
  return { ...attempt, requestId: randomUUID(), method: wire.List };
}

async function readsWithoutWriting()
{
  const setup = await registered();
  const before = await setup.store.head(setup.subject);
  const listing = nextPage(setup.install);
  for (const reference of [setup.install, listing])
  {
    const reply = await setup.decide(reference);
    assert.deepEqual(reply, { ...reference, approved: true });
  }
  const after = await setup.store.head(setup.subject);
  assert.strictEqual(after, before);
}
it('permits the fixed installation reads without writing an event', readsWithoutWriting);

async function checksEveryPage()
{
  const setup = await registered();
  const first = await setup.decide(setup.install);
  assert.isTrue(first.approved);
  const refresh = await setup.capture(wire.Personal);
  const expired = await setup.decide(nextPage(setup.install));
  assert.isFalse(expired.approved);
  const current = await setup.decide(refresh);
  assert.isTrue(current.approved);

  const data = { serverId: wire.Server, unpublishedBy: wire.Admin };
  const revoked = await setup.record(wire.Unpublished, data);
  const stale = await setup.decide(nextPage(refresh));
  assert.isFalse(stale.approved);

  const fresh = { ...refresh, requestId: randomUUID(), policyRevision: revoked.sequence };
  const renewed = await setup.decide(fresh);
  assert.isTrue(renewed.approved);
  const later = await setup.decide(nextPage(fresh));
  assert.isTrue(later.approved);
}
it('stops the old job after a policy change and allows a fresh unpublished read', checksEveryPage);

async function refusesReplacedRegistration()
{
  const setup = await registered();
  const original = setup.install;
  const first = await setup.decide(original);
  assert.isTrue(first.approved);
  const replacement = await setup.record(wire.Registered, { serverId: wire.Server, ...registration });
  const stale = await setup.decide(nextPage(original));
  assert.isFalse(stale.approved);
  const incorrect = {
    ...nextPage(original),
    policyRevision: replacement.sequence,
    registrationSequence: replacement.sequence,
  };
  const reply = await setup.decide(incorrect);
  assert.isFalse(reply.approved);
}
it('checks the registration identity as well as its position', refusesReplacedRegistration);

async function refusesRejected()
{
  const setup = await registered();
  const refresh = await setup.capture(wire.None);
  const active = await setup.decide(refresh);
  assert.isTrue(active.approved);
  const data = { serverId: wire.Server, reason: wire.Refusal };
  const rejected = await setup.record(wire.Rejected, data);
  const old = await setup.decide(nextPage(refresh));
  assert.isFalse(old.approved);
  const latest = { ...refresh, requestId: randomUUID(), policyRevision: rejected.sequence };
  const fresh = await setup.decide(latest);
  assert.isFalse(fresh.approved);
}
it('refuses a rejected registration even at the latest revision', refusesRejected);

async function refusesCompany()
{
  const setup = await registered();
  const refresh = await setup.capture(wire.Company);
  const reply = await setup.decide(refresh);
  assert.isFalse(reply.approved);
}
it('keeps company accounts out of the remote refresh job', refusesCompany);

async function refusesAnotherTarget()
{
  const setup = await registered();
  const extra = { ...setup.install, cursor: 'not-for-approval' };
  const reader = vi.spyOn(setup.store, 'readStream');
  await rejects(setup.decide(extra), ZodError);
  assert.isEmpty(reader.mock.calls);
  const different = { ...setup.install, serverId: 'missing' };
  const reply = await setup.decide(different);
  assert.isFalse(reply.approved);
}
it('checks the request shape before reading and denies a missing server', refusesAnotherTarget);

async function refusesHosted()
{
  const setup = await registered(wire.Server, hosted);
  const reply = await setup.decide(setup.install);
  assert.isFalse(reply.approved);
}
it('cannot use the remote agent to start a hosted image', refusesHosted);

async function keepsLocal()
{
  const setup = await registered('memory');
  const reader = vi.spyOn(setup.store, 'readStream');
  const memory = await setup.decide(setup.install);
  assert.isFalse(memory.approved);
  const foreign = { ...setup.install, silo: 'another', serverId: wire.Server };
  const wrongSilo = await setup.decide(foreign);
  assert.isFalse(wrongSilo.approved);
  assert.isEmpty(reader.mock.calls);
}
it('refuses a foreign silo or bundled Memory before reading a stream', keepsLocal);
