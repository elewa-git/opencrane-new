/** @file Verify the gateway stops using a catalogue when its registration or approval changes. */
import { rejects } from 'node:assert/strict';
import { setTimeout as pause } from 'node:timers/promises';
import { z } from 'zod';
import { databases } from '@opencrane/authz/testing';
import { countReads, natsFixture } from '@opencrane/nats-broker-fixture';
import type { EventEnvelope } from '@opencrane/events-envelope/types';
import type { EventPayload } from '@opencrane/events-definitions/types';
import { installMemoryPolicy } from '@opencrane/tools-catalogue/memory-policy';
import { discoverInventory } from '@opencrane/agents-catalogue/discover';
import { readToolPolicy } from '@opencrane/tools-review/choices';
import { envelope } from '@opencrane/event-store/model-event';
import { history } from '@opencrane/event-store/event-history';
import { remoteFixture } from '@opencrane/models/testing/remote-mcp';
import { mcpCatalogue } from '@opencrane/projections-tools-register';
import { pgDb } from '@opencrane/projections-database/postgres';
import { assert, expect, it, onTestFinished, vi } from 'vitest';
import type { CatalogueReference } from '@opencrane/tools-catalogue-approval/reference.types';

import { catalogueAccess, gatewayServices } from '../../../../infra/dev-stack/private-gateway.ts';
import { remoteCatalogueWatch as watchWithApproval } from '../../src/discovery/remote-catalogue-watch.ts';

const { remoteCatalogueWatch } = gatewayServices;


// Keep the wire examples independent of the production catalogue.
const wire = {
  Silo: 'test',
  Remote: 'remote',
  Complete: 'complete',
  Public: 'public',
  Discover: 'server/discover',
  List: 'tools/list',
  Schema: 'object',
  Appended: 'appended',
  NoAccount: 'none',
  ToolsChanged: 'mcp.tools_changed',
  Unchanged: 'unchanged',
} as const;

const actionName = { Read: 'Read', Inspect: 'Inspect' } as const;
const hold = {
  Zero: 'zero',
  Drift: 'drift',
  Cost: 'cost',
  Details: 'details',
  Leader: 'leader',
  Restart: 'restart',
} as const;
const restore = 'restore';
const checkResult = { Pending: 'pending', Resolved: 'resolved', Refused: 'refused' } as const;

type Hold = (typeof hold)[keyof typeof hold];
type CheckResult = (typeof checkResult)[keyof typeof checkResult];

const serverName = z.string();
const remoteRow = z.strictObject({
  silo: z.literal(wire.Silo),
  server_id: serverName.min(1),
  source_kind: z.literal(wire.Remote),
});
const catalogueResult = z.object({ rows: z.array(remoteRow) });

async function fixture(ttlMs = 600_000)
{
  const nats = await natsFixture();
  const storage = await databases();
  const db = pgDb(storage.queue);
  const remote = await remoteFixture();
  await mcpCatalogue.create(db);
  let description = 'Original';
  let costCents: number | undefined = 0;
  let action: string = actionName.Read;
  function reply(method: string)
  {
    const cache = { resultType: wire.Complete, ttlMs, cacheScope: wire.Public };
    if (method === wire.Discover) {
      return { ...cache, supportedVersions: ['2026-07-28'], capabilities: { tools: {} },
        _meta: { 'io.modelcontextprotocol/serverInfo': { name: 'Fixture', version: '1' } } };
    }
    return { ...cache, tools: [{ name: 'read', description, inputSchema: { type: wire.Schema },
      _meta: { 'io.opencrane/costCents': costCents, 'io.opencrane/review': {
        action, consequence: 'Reads a record', targetArgument: 'record',
        fields: ['record'], stepUp: false,
      } } }] };
  }
  remote.respond(reply);
  function call(method: string)
  {
    const resultJson = JSON.stringify(reply(method));
    return Promise.resolve(resultJson);
  }
  async function append(serverId: string, type: string, data: EventPayload, silo: string = wire.Silo)
  {
    const event = envelope(silo, `mcp-${serverId}`, type, data);
    const expectedSequence = await nats.store.head(event.subject);
    const result = await nats.store.append({ event, expectedSequence });
    if (result.status !== wire.Appended) {
      throw new Error('Fixture append failed');
    }
    await mcpCatalogue.apply(db, event, result.sequence);
  }
  async function register(serverId: string, silo: string = wire.Silo)
  {
    await append(serverId, 'mcp.server_registered', { serverId, kind: wire.Remote,
      locator: 'https://mcp.example.test/mcp', registeredBy: 'admin' }, silo);
    const inventory = await discoverInventory(call);
    assert.lengthOf(inventory.tools, 1);
    await append(serverId, 'mcp.server_discovered', { ...inventory, serverId,
      connectionId: `installed-${serverId}`, accountMode: wire.NoAccount }, silo);
  }
  const requireLeader = vi.fn();
  requireLeader.mockResolvedValue(undefined);
  const watch = remoteCatalogueWatch(
    db, nats.store, wire.Silo, requireLeader, remote.network);
  async function cleanup()
  {
    watch.close();
    vi.restoreAllMocks();
    vi.useRealTimers();
    await remote.close();
    await storage.close();
    await nats.close();
  }
  onTestFinished(cleanup);
  function change(mode: string)
  {
    if (mode === hold.Cost) {
      costCents = undefined;
    } else if (mode === hold.Details) {
      action = actionName.Inspect;
    } else if (mode === restore) {
      description = 'Original';
    } else {
      description = 'Changed';
    }
  }
  return { nats, db, remote, watch, register, requireLeader, change, reply, append };
}

function expectHeld(watch: ReturnType<typeof remoteCatalogueWatch>, serverId: string)
{
  function requireCurrent()
  {
    watch.requireCurrent(serverId);
  }
  assert.throws(requireCurrent);
}

async function lateRegistration()
{
  const setup = await fixture();
  const { watch } = setup;
  await watch.check();
  await setup.register('late');
  expectHeld(watch, 'late');
  const first = watch.check();
  const concurrent = watch.check();
  await Promise.all([first, concurrent]);
  watch.requireCurrent('late');
  assert.lengthOf(setup.remote.calls, 2);
  const before = await readToolPolicy(setup.nats.store, wire.Silo, 'late');
  const start = Date.now();
  vi.useFakeTimers({ toFake: ['Date'] });
  for (let elapsed = 1000; elapsed <= 310_000; elapsed += 1000) {
    vi.setSystemTime(start + elapsed);
    await watch.check();
    watch.requireCurrent('late');
  }
  const after = await readToolPolicy(setup.nats.store, wire.Silo, 'late');
  assert.strictEqual(after.policyRevision, before.policyRevision);
  assert.lengthOf(setup.remote.calls, 4);
  for (const call of setup.remote.calls) {
    assert.isUndefined(call.headers.authorization);
    assert.strictEqual(call.hostname, 'mcp.example.test');
    assert.include([wire.Discover, wire.List], call.method);
  }
  await setup.db.query('DELETE FROM mcp_catalogue WHERE server_id = $1', ['late']);
  await watch.check();
  expectHeld(watch, 'late');
}
it('adds late registrations, shares captures, renews beyond five minutes and removes rows',
  lateRegistration);

async function boundedRows()
{
  const setup = await fixture();
  await setup.register('foreign', 'other');
  await setup.register('server-00');
  await setup.watch.check();
  for (let index = 1; index < 33; index++) {
    const number = String(index);
    await setup.register(`server-${number.padStart(2, '0')}`);
  }
  // Check the row limit without requiring every candidate to become ready at once.
  setup.remote.setAnswers(['127.0.0.1']);
  const reader = vi.spyOn(setup.nats.store, 'readStream');
  const query = vi.spyOn(setup.db, 'query');
  await rejects(setup.watch.check());
  const rows = catalogueResult.parse(await query.mock.results[0]!.value);
  assert.lengthOf(rows.rows, 32);
  const subjects = new Set<string>();
  for (const call of reader.mock.calls) {
    subjects.add(call[0]);
  }
  assert.strictEqual(subjects.has('mcp-server-31'), true);
  assert.strictEqual(subjects.has('mcp-server-32'), false);
  setup.watch.requireCurrent('server-00');
  expectHeld(setup.watch, 'server-32');
  expectHeld(setup.watch, 'foreign');
  expectHeld(setup.watch, 'missing');
  assert.lengthOf(setup.remote.calls, 2);
}

it('bounds same-silo rows and refuses overflow, foreign and missing servers', boundedRows);

async function heldWatch(mode: Hold)
{
  const setup = await fixture(mode === hold.Zero ? 0 : 600_000);
  await setup.register('held');
  await setup.watch.check();
  if (mode === hold.Drift || mode === hold.Cost || mode === hold.Details) {
    setup.change(mode);
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(Date.now() + 270_000);
    await setup.watch.check();
    const rows = await history(setup.nats.store, 'mcp-held', wire.Silo);
    assert.strictEqual(rows.at(-1)?.event.type, wire.ToolsChanged);
  }
  if (mode === hold.Leader) {
    setup.requireLeader.mockRejectedValue(new Error('Lost lease'));
    await rejects(setup.watch.check());
  }
  if (mode === hold.Restart) {
    setup.watch.close();
    const replacement = remoteCatalogueWatch(setup.db, setup.nats.store, wire.Silo,
      setup.requireLeader, setup.remote.network);
    onTestFinished(replacement.close);
    expectHeld(replacement, 'held');
  }
  expectHeld(setup.watch, 'held');
}
const checkHold = it.each(Object.values(hold));
checkHold(
  'keeps remote calls held after %s', heldWatch);

async function unavailableRows()
{
  const setup = await fixture();
  await setup.register('held');
  await setup.watch.check();
  const before = await readToolPolicy(setup.nats.store, wire.Silo, 'held');
  const reader = vi.spyOn(setup.db, 'query');
  reader.mockRejectedValue(new Error('ROW_SECRET_CANARY'));
  await rejects(setup.watch.check(), /Catalogue rows unavailable/u);
  expectHeld(setup.watch, 'held');
  reader.mockRestore();
  await setup.watch.check();
  const after = await readToolPolicy(setup.nats.store, wire.Silo, 'held');
  assert.isAbove(after.policyRevision, before.policyRevision);
  const saved = await history(setup.nats.store, 'mcp-held', wire.Silo);
  assert.notInclude(JSON.stringify(saved), 'ROW_SECRET_CANARY');
}
it('invalidates old approvals after a row-read failure', unavailableRows);

async function failedDriftAppend()
{
  const setup = await fixture();
  await setup.register('held');
  await setup.watch.check();
  setup.change(hold.Drift);
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(Date.now() + 270_000);
  const append = setup.nats.store.append.bind(setup.nats.store);
  async function refuseDrift(command: Parameters<typeof append>[0])
  {
    const eventShape = z.object({ type: z.string() });
    const event = eventShape.parse(command.event);
    if (event.type === wire.ToolsChanged) {
      expectHeld(setup.watch, 'held');
      throw new Error('Store unavailable');
    }
    return append(command);
  }
  const writer = vi.spyOn(setup.nats.store, 'append');
  writer.mockImplementation(refuseDrift);
  await rejects(setup.watch.check());
  writer.mockRestore();
  await setup.db.query("UPDATE mcp_catalogue SET source_kind = 'hosted'");
  await setup.watch.check();
  await setup.db.query('UPDATE mcp_catalogue SET source_kind = $1', [wire.Remote]);
  setup.change(restore);
  vi.setSystemTime(Date.now() + 5000);
  await setup.watch.check();
  expectHeld(setup.watch, 'held');
}
it('keeps an unsaved drift hold through row removal and an unchanged recapture', failedDriftAppend);

async function refusesWildcardRow()
{
  const setup = await fixture();
  await setup.register('held');
  await setup.db.query("UPDATE mcp_catalogue SET server_id = '*'");
  const reader = vi.spyOn(setup.nats.store, 'readStream');
  await rejects(setup.watch.check(), /Catalogue rows unavailable/u);
  assert.isEmpty(reader.mock.calls);
}
it('refuses a wildcard catalogue id before reading event history', refusesWildcardRow);

async function slowMembershipRead()
{
  const setup = await fixture();
  await setup.register('held');
  await setup.watch.check();
  const query = setup.db.query.bind(setup.db);
  const late = Promise.withResolvers<Awaited<ReturnType<typeof query>>>();
  const rows = await query('SELECT silo, server_id, source_kind FROM mcp_catalogue');
  function delayedRead()
  {
    return late.promise;
  }
  const reader = vi.spyOn(setup.db, 'query');
  reader.mockImplementationOnce(delayedRead);
  const checking = setup.watch.check();
  let result: CheckResult = checkResult.Pending;
  function resolved()
  {
    result = checkResult.Resolved;
  }
  function refused()
  {
    result = checkResult.Refused;
  }
  const settled = checking.then(resolved, refused);
  // Check the access hold at the deadline, before waiting for its saved failure record.
  // Allow that event append to finish before checking the returned refusal.
  await pause(1100);
  expectHeld(setup.watch, 'held');
  await settled;
  assert.strictEqual(result, 'refused');
  await setup.watch.check();
  setup.watch.requireCurrent('held');
  assert.lengthOf(reader.mock.calls, 2);
  assert.lengthOf(setup.remote.calls, 4);
  await query('DELETE FROM mcp_catalogue WHERE server_id = $1', ['held']);
  await setup.watch.check();
  expectHeld(setup.watch, 'held');
  const beforeLateResult = await readToolPolicy(setup.nats.store, wire.Silo, 'held');
  late.resolve(rows);
  await settled;
  await pause(0);
  expectHeld(setup.watch, 'held');
  assert.deepEqual(await readToolPolicy(setup.nats.store, wire.Silo, 'held'), beforeLateResult);
  assert.lengthOf(setup.remote.calls, 4);
}
it('holds after a one-second membership deadline and ignores a late read during recovery',
  slowMembershipRead);

async function schedulesShortTtl()
{
  const setup = await fixture(500);
  await setup.register('short');
  // Freeze Date alone so polling does not advance the catalogue's time.
  vi.setSystemTime(Date.now());
  await setup.watch.check();
  const before = await readToolPolicy(setup.nats.store, wire.Silo, 'short');
  const errors = vi.fn();
  setup.watch.tick(errors);
  // Keep real timers and service calls, but advance Date only after each saved refresh.
  // Avoid turning shared-machine delays into an artificial expiry between assertions.
  const startedAt = Date.now();
  const initialCalls = setup.remote.calls.length;
  for (let refresh = 1; refresh <= 14; refresh++) {
    vi.setSystemTime(startedAt + refresh * 125);
    function captureCount()
    {
      return setup.remote.calls.length;
    }
    const calls = expect.poll(captureCount);
    await calls.toBe(initialCalls + refresh * 2);
    await setup.watch.check();
    setup.watch.requireCurrent('short');
  }
  setup.watch.requireCurrent('short');
  const after = await readToolPolicy(setup.nats.store, wire.Silo, 'short');
  assert.strictEqual(after.policyRevision, before.policyRevision);
  assert.isAtLeast(setup.remote.calls.length, 8);
  assert.isEmpty(errors.mock.calls);
}
it('schedules healthy 500 ms catalogues before expiry without waiting for another tick',
  schedulesShortTtl);


async function renewsBuiltInMemory()
{
  const setup = await fixture();
  await installMemoryPolicy(setup.nats.store, wire.Silo);
  const rows = await history(setup.nats.store, 'mcp-memory', wire.Silo);
  for (const row of rows) await mcpCatalogue.apply(setup.db, row.event, row.sequence);
  await setup.watch.check();
  setup.watch.requireCurrent('memory');
  const before = await readToolPolicy(setup.nats.store, wire.Silo, 'memory');
  const start = Date.now();
  vi.useFakeTimers({ toFake: ['Date'] });
  for (const elapsed of [270_000, 540_000]) {
    vi.setSystemTime(start + elapsed);
    await setup.watch.check();
    setup.watch.requireCurrent('memory');
    const renewed = await readToolPolicy(setup.nats.store, wire.Silo, 'memory');
    assert.strictEqual(renewed.published, true);
    assert.strictEqual(renewed.policyRevision, before.policyRevision);
    assert.isAbove(Date.parse(renewed.expiresAt!), Date.now());
  }
  assert.deepEqual(setup.remote.calls, []);
}
it('renews the bundled Memory policy beyond five minutes without a remote request',
  renewsBuiltInMemory);

async function refusesBorrowedMemoryIdentity()
{
  const setup = await fixture();
  await setup.register('memory');
  await rejects(setup.watch.check(), /Memory policy registration unavailable/u);
  expectHeld(setup.watch, 'memory');
  assert.deepEqual(setup.remote.calls, []);
}
it('refuses a remote registration using the bundled Memory name', refusesBorrowedMemoryIdentity);

const nextCursor = 'second-page';
const requestId = z.uuid();

async function keepsRegisteredTarget()
{
  const setup = await fixture();
  await setup.register('paged');

  function page(method: string, cursor?: string)
  {
    const result = setup.reply(method);
    if (method === wire.Discover)
      return result;
    if (cursor === undefined)
      return { ...result, nextCursor };
    return { ...result, tools: [] };
  }

  setup.remote.respond(page);
  await setup.watch.check();
  setup.watch.requireCurrent('paged');

  const metadata = {
    'io.modelcontextprotocol/protocolVersion': '2026-07-28',
    'io.modelcontextprotocol/clientCapabilities': {},
  };
  const requests = [
    { method: wire.Discover, params: { _meta: metadata } },
    { method: wire.List, params: { _meta: metadata } },
    { method: wire.List, params: { cursor: nextCursor, _meta: metadata } },
  ];
  assert.lengthOf(setup.remote.calls, requests.length);
  for (const [index, request] of requests.entries())
  {
    const call = setup.remote.calls[index]!;
    const id = requestId.parse(call.body['id']);
    assert.strictEqual(call.hostname, 'mcp.example.test');
    assert.isUndefined(call.headers.authorization);
    assert.isUndefined(call.headers.cookie);
    assert.deepEqual(call.body, { jsonrpc: '2.0', id, ...request });
  }
}
it('uses the registered host and sends only discovery and list requests', keepsRegisteredTarget);

async function revokesBeforeNextPage()
{
  const setup = await fixture();
  setup.watch.close();
  const serverId = 'changing';
  await setup.register(serverId);
  const network = setup.remote.network;
  const access = catalogueAccess(setup.nats.store, wire.Silo, network);
  const requests: CatalogueReference[] = [];

  async function approve(request: CatalogueReference, signal: AbortSignal)
  {
    requests.push(request);
    if (request.method === wire.List)
    {
      const data = { serverId, unpublishedBy: 'admin' };
      await setup.append(serverId, 'mcp.server_unpublished', data);
    }
    return access.approve(request, signal);
  }

  const checking = { approve, network };
  const watch = watchWithApproval(
    setup.db, setup.nats.store, wire.Silo, setup.requireLeader, checking,
  );
  onTestFinished(watch.close);
  await rejects(watch.check(), /Catalogue permission unavailable/u);
  expectHeld(watch, serverId);
  assert.lengthOf(requests, 2);
  assert.strictEqual(requests[0]?.method, wire.Discover);
  assert.strictEqual(requests[1]?.method, wire.List);
  assert.strictEqual(requests[0]?.policyRevision, requests[1]?.policyRevision);
  assert.notStrictEqual(requests[0]?.requestId, requests[1]?.requestId);
  assert.lengthOf(setup.remote.calls, 1);
  assert.strictEqual(setup.remote.calls[0]?.method, wire.Discover);
}
it('refuses the next page when policy changes during refresh', revokesBeforeNextPage);

async function stopsBeforeNextPage()
{
  const setup = await fixture();
  await setup.register('cancelled');
  const before = await setup.nats.store.head('mcp-cancelled');

  function page(method: string)
  {
    const result = setup.reply(method);
    if (method === wire.Discover)
      return result;
    setup.watch.close();
    return { ...result, nextCursor };
  }

  setup.remote.respond(page);
  await rejects(setup.watch.check(), /Catalogue watch stopped/u);
  expectHeld(setup.watch, 'cancelled');
  const after = await setup.nats.store.head('mcp-cancelled');
  assert.strictEqual(after, before);
  assert.lengthOf(setup.remote.calls, 2);
  assert.strictEqual(setup.remote.calls[0]?.method, wire.Discover);
  assert.strictEqual(setup.remote.calls[1]?.method, wire.List);
}
it('stops before the next list page and saves no partial result on close', stopsBeforeNextPage);

async function capturesWithoutReplayingOldChecks()
{
  const setup = await fixture();
  await setup.register('large');
  const before = await readToolPolicy(setup.nats.store, wire.Silo, 'large');
  const checks: EventEnvelope[] = [];
  for (let index = 0; index < 1000; index++) {
    const data = { serverId: 'large', outcome: wire.Unchanged,
      schemaDigest: before.catalogue!.schemaDigest,
      checkedAt: before.checkedAt, expiresAt: before.expiresAt };
    checks.push(envelope(wire.Silo, 'mcp-large', 'mcp.catalogue_checked', data));
  }
  await setup.nats.seed(checks);
  const saved = await readToolPolicy(setup.nats.store, wire.Silo, 'large');
  const reads = countReads(setup.nats.store);
  await setup.watch.check();
  setup.watch.requireCurrent('large');
  for (const call of reads.calls) {
    assert.strictEqual(call.subject, 'mcp-large');
    assert.isAbove(call.fromSequence, saved.sequence);
  }
  assert.lengthOf(setup.remote.calls, 2);
}
it('captures a remote catalogue without replaying its old checks', capturesWithoutReplayingOldChecks);
