import { createConnection, createServer, type Socket } from 'node:net';
import { once } from 'node:events';
import { dirname } from 'node:path';
import { ChildProcess, execFile } from 'node:child_process';
import { readFile, readdir, rename, stat, writeFile } from 'node:fs/promises';
import { request } from 'node:http';
import { z } from 'zod';
import { promisify } from 'node:util';
import type { EventPayload } from '@opencrane/events-definitions/types';
import { databases } from '@opencrane/authz-fixture';
import { createLogger } from '@opencrane/observability';
import { connectProjectionDb, pgDb } from '@opencrane/projections-database/postgres';
import { ProjectionRunner } from '@opencrane/projections/runner';
import { mcpCatalogue } from '@opencrane/projections-tools-register';
import { readPublication } from '@opencrane/projections-tools-register/publication';
import { assert, expect, it, onTestFinished, vi } from 'vitest';
import { gatewayObservationSchema } from '@opencrane/events-tools-gateway';
import { getEventDefinition } from '@opencrane/events/event-lookup';
import { eventEnvelopeSchema } from '@opencrane/events-envelope';
import { lostReplyStore, natsFixture } from '@opencrane/nats-broker-fixture';
import { catalogueDigest, toolReviewDigest } from '@opencrane/events-tools-revisions';
import { losslessJson } from '@opencrane/events-json';
import { toolPolicyFromRows } from '@opencrane/tools-review/choices';
import { publicationEntry } from '@opencrane/tools-review/publication';
import { envelope } from '@opencrane/event-store/model-event';
import { history } from '@opencrane/event-store/event-history';
import { publicationDigest } from '@opencrane/tools-review/publication';
import { gatewayConfigurationCurrent, prepareGatewayConfiguration }
  from '@opencrane/tools-gateway-publication/generation';
import { startTestGateway } from '@opencrane/models-gateway-fixture/process';
import { gatewayConfigurationWorker } from '@opencrane/tools-gateway-configuration/worker';
import { gatewayDelivery } from '@opencrane/tools-gateway-delivery';
import { acquireGatewayTestLock, gatewayFixture } from '@opencrane/models-gateway-fixture/delivery';
import { freePort } from '@opencrane/nats-network-fixture/ports';

const appendEventSchema = eventEnvelopeSchema(z.unknown());

async function fixture() {
  const nats = await natsFixture();
  async function closeNats() {
    await nats.close();
  }
  onTestFinished(closeNats);
  const storage = await databases();
  onTestFinished(storage.close.bind(storage));
  const db = pgDb(storage.queue);
  const setup = await gatewayFixture();
  const faulty = await lostReplyStore(nats.connection);
  function declaration(name: string) {
    const definition = JSON.stringify({ name, description: 'CATALOGUE-CANARY',
      inputSchema: { type: 'object' } });
    return { name, definition, revision: losslessJson(definition).digest,
      reviewed: false, costCents: 0 as const,
      review: { action: 'Read a record', consequence: 'Show the record',
        targetArgument: 'id', fields: ['id'], stepUp: false } };
  }
  const tools = ['read', 'delete'].map(declaration);
  const now = Date.now();
  const catalogue = { serverId: 'alpha', connectionId: 'installed', accountMode: 'none',
    toolCount: 2, tools, schemaDigest: catalogueDigest(tools),
    checkedAt: new Date(now).toISOString(), expiresAt: new Date(now + 300_000).toISOString() };
  await nats.seed([envelope('test', 'mcp-alpha', 'mcp.server_registered',
    { serverId: 'alpha', kind: 'remote', locator: 'https://fixture.example.test',
      registeredBy: 'admin' })]);
  await nats.seed([envelope('test', 'mcp-alpha', 'mcp.server_discovered', catalogue)]);
  function choice(tool: typeof tools[number]) {
    const mode = tool.name === 'read' ? 'allow' : 'block';
    return { name: tool.name, revision: tool.revision, mode, reviewDigest: toolReviewDigest(tool) };
  }
  const review = { serverId: 'alpha', connectionId: 'installed', accountMode: 'none',
    catalogueDigest: catalogue.schemaDigest, policyRevision: await nats.store.head('mcp-alpha'),
    reviewedBy: 'admin', tools: tools.map(choice) };
  const reviewed = envelope('test', 'mcp-alpha', 'mcp.server_reviewed', review);
  reviewed.principal = { kind: 'human', id: 'admin' };
  await nats.seed([reviewed]);
  const policy = toolPolicyFromRows(await history(nats.store, 'mcp-alpha', 'test'));
  const entry = publicationEntry(policy)!;
  const intent = { serverId: 'alpha', publishedBy: 'admin', commandId: 'publish-alpha',
    expectedSequence: policy.sequence, reviewRevision: policy.reviewRevision,
    fragmentDigest: publicationDigest(entry) };
  await nats.seed([envelope('test', 'mcp-alpha', 'mcp.server_published', intent)]);
  const member = { entry, sourceSequence: await nats.store.head('mcp-alpha'),
    fragmentDigest: publicationDigest(entry), changeRef: 'publish-alpha' };
  const saved = { changeRef: 'publish-alpha', generation: 1, rendererVersion: '1' as const,
    members: [member] };
  const record = { ...saved, recordDigest: publicationDigest(saved) };
  await nats.seed([envelope('test', 'gateway-config-test', 'gateway.configuration_requested', record)]);
  const settings = { ...setup.options,
    memoryRoute: { serverId: 'memory', connectionId: 'internal', upstream: 'unused' } };
  const options = { db, mode: 'live' as const, store: faulty.store, silo: 'test', child: setup.child,
    configFile: setup.options.configFile, controlPort: await freePort(), settings };
  const delivery = gatewayDelivery(options);
  await delivery.deliver(record);
  async function acknowledged() {
    expect(await delivery.observe()).not.toBeNull();
  }
  return { ...setup, nats, record, delivery, options, acknowledged, faulty, storage };
}

async function publicationStatus(setup: Awaited<ReturnType<typeof fixture>>, now = new Date()) {
  const logger = createLogger('publication-status', { level: 'silent' });
  const runner = new ProjectionRunner(setup.options.db, setup.nats.reader, logger);
  await runner.initialise(mcpCatalogue);
  await runner.run(mcpCatalogue);
  return readPublication(setup.options.db, 'test', 'alpha', now);
}

async function readsExactPublication() {
  const setup = await fixture();
  expect(await publicationStatus(setup)).toMatchObject({ status: 'applying',
    stage: 'observation', reason: 'not_observed', generation: 1, changeRef: 'publish-alpha' });
  await expect.poll(setup.acknowledged, { timeout: 5000 }).toBeUndefined();
  const ready = await publicationStatus(setup);
  expect(ready).toMatchObject({ status: 'ready', generation: 1,
    recordDigest: setup.record.recordDigest, changeRef: 'publish-alpha' });
  expect(ready).toHaveProperty('configDigest');
  expect(ready).toHaveProperty('observedAt');
  expect(Object.keys(ready).sort()).toEqual(['changeRef', 'configDigest', 'fragmentDigest',
    'generation', 'observedAt', 'recordDigest', 'requestedAt', 'status']);
  const position = await setup.nats.store.head();
  const probe = vi.spyOn(globalThis, 'fetch');
  const append = vi.spyOn(setup.nats.store, 'append');
  const logger = createLogger('publication-rebuild', { level: 'silent' });
  const runner = new ProjectionRunner(setup.options.db, setup.nats.reader, logger);
  await runner.rebuild(mcpCatalogue);
  expect(await readPublication(setup.options.db, 'test', 'alpha')).toEqual(ready);
  expect(probe).not.toHaveBeenCalled();
  expect(append).not.toHaveBeenCalled();
  expect(await setup.nats.store.head()).toBe(position);
  vi.restoreAllMocks();
  const { recordDigest: _digest, ...saved } = setup.record;
  const next = { ...saved, generation: 2 };
  const record = { ...next, recordDigest: publicationDigest(next) };
  const rows = await history(setup.nats.store, 'gateway-config-test', 'test');
  const observed = gatewayObservationSchema.parse(rows.at(-1)!.event.data);
  const observation = { ...observed, generation: 2, recordDigest: record.recordDigest };
  await setup.nats.seed([
    envelope('test', 'gateway-config-test', 'gateway.configuration_requested', record),
    envelope('test', 'gateway-config-test', 'gateway.configuration_observed', observation),
  ]);
  expect(await publicationStatus(setup)).toMatchObject({ status: 'applying', stage: 'receipt',
    generation: 2 });
}
it('reads exact receipts and rebuilds the same status without appends or probes', readsExactPublication);

async function refusesMismatchedPublication(field: string) {
  const setup = await fixture();
  await expect.poll(setup.acknowledged, { timeout: 5000 }).toBeUndefined();
  const rows = await history(setup.nats.store, 'gateway-config-test', 'test');
  const receipt = gatewayObservationSchema.parse(rows.at(-1)!.event.data);
  const changes: Record<string, unknown> = { generation: 2, recordDigest: 'e'.repeat(64),
    configDigest: 'e'.repeat(64), processRef: '00000000-0000-4000-8000-000000000099',
    observedAt: '2026-01-01T00:00:00.000Z' };
  const data = { ...receipt, [field]: changes[field] };
  await setup.nats.seed([envelope('test', 'gateway-config-test',
    'gateway.configuration_observed', data)]);
  expect(await publicationStatus(setup)).toMatchObject({ status: 'applying' });
}
it.each(['generation', 'recordDigest', 'configDigest', 'processRef', 'observedAt'])(
  'refuses a receipt with a different %s', refusesMismatchedPublication);

async function refusesForeignReceipt() {
  const setup = await fixture();
  const member = setup.record.members[0]!;
  const observed = { generation: 1, recordDigest: setup.record.recordDigest,
    configDigest: 'a'.repeat(64), processRef: '00000000-0000-4000-8000-000000000001',
    observedAt: new Date().toISOString() };
  const foreign = envelope('other', 'gateway-config-other', 'gateway.configuration_observed',
    { ...observed, outcome: 'loaded' });
  const receipt = { ...observed, serverId: 'alpha', changeRef: member.changeRef,
    reviewRevision: member.entry.reviewRevision, fragmentDigest: member.fragmentDigest,
    sourceSequence: member.sourceSequence };
  await setup.nats.seed([foreign, envelope('test', 'mcp-alpha',
    'mcp.configuration_observed', receipt)]);
  expect(await publicationStatus(setup)).toMatchObject({ status: 'applying', stage: 'observation' });
}
it('refuses a member receipt supported only by another silo observation', refusesForeignReceipt);

async function reportsReadFailure(timeout: boolean) {
  const setup = await fixture();
  await publicationStatus(setup);
  function unavailable(): Promise<never> {
    if (timeout) return new Promise<never>(pending);
    return Promise.reject(new Error('PRIVATE-ROUTE-CANARY'));
  }
  function pending() {}
  const db = { query: unavailable };
  vi.useFakeTimers();
  try {
    const reading = readPublication(db, 'test', 'alpha');
    await vi.advanceTimersByTimeAsync(10_001);
    expect(await reading).toEqual({ status: 'unknown', stage: 'read', reason: 'unavailable' });
  } finally {
    vi.useRealTimers();
  }
}
it.each([false, true])('keeps failed or timed-out reads unknown (timeout: %s)', reportsReadFailure);

async function recordsOnlyLiveAcknowledgement() {
  const setup = await fixture();
  const subject = 'gateway-config-test';
  expect(await history(setup.nats.store, subject, 'test')).toHaveLength(1);
  expect(setup.delivery.acknowledged()).toBeNull();
  setup.faulty.loseNextReply();
  await expect.poll(setup.acknowledged, { timeout: 5000 }).toBeUndefined();
  const rows = await history(setup.nats.store, subject, 'test');
  expect(rows).toHaveLength(2);
  expect(rows[1]!.event.type).toBe('gateway.configuration_observed');
  expect(rows[1]!.event.data).toMatchObject({ generation: 1,
    recordDigest: setup.record.recordDigest, outcome: 'loaded' });
  expect(await setup.delivery.observe()).toEqual(rows[1]);
  const observation = { generation: 1, recordDigest: setup.record.recordDigest,
    members: setup.record.members, position: rows[1]!.sequence };
  expect(setup.delivery.acknowledged()).toEqual(observation);
  expect(await gatewayConfigurationCurrent(setup.nats.store, 'test', setup.record)).toBe(true);
  expect(await prepareGatewayConfiguration(setup.nats.store, 'test', 'alpha', 'publish-alpha'))
    .toEqual(setup.record);
  const replay = gatewayDelivery({ ...setup.options, mode: 'replay' });
  expect(await replay.observe()).toBeNull();
  expect(replay.acknowledged()).toBeNull();
  const bytes = await readFile(setup.options.configFile);
  await replay.deliver(setup.record);
  expect(await replay.observe()).toBeNull();
  expect(await readFile(setup.options.configFile)).toEqual(bytes);
  expect(await history(setup.nats.store, subject, 'test')).toHaveLength(2);
  await setup.gateway.stop('SIGKILL');
  expect(setup.delivery.acknowledged()).toBeNull();
  expect(await setup.delivery.observe()).toBeNull();
  let child: ChildProcess | undefined;
  function spawned(value: ChildProcess) {
    child = value;
  }
  const gateway = await startTestGateway({ ...setup.options.settings, onChildSpawn: spawned });
  async function stop() {
    await gateway.stop('SIGKILL');
  }
  onTestFinished(stop);
  const replacement = gatewayDelivery({ ...setup.options, child: child! });
  expect(await replacement.observe()).toBeNull();
  expect(replacement.acknowledged()).toBeNull();
  await replacement.deliver(setup.record);
  async function reobserved() {
    expect(await replacement.observe()).not.toBeNull();
  }
  await expect.poll(reobserved, { timeout: 5000 }).toBeUndefined();
  const later = await history(setup.nats.store, subject, 'test');
  expect(later).toHaveLength(3);
  const first = gatewayObservationSchema.parse(rows[1]!.event.data);
  const second = gatewayObservationSchema.parse(later[2]!.event.data);
  expect(second.processRef).not.toBe(first.processRef);
  const receipts = await memberReceipts(setup);
  expect(receipts).toHaveLength(2);
  expect(receipts[0]!.event.data).toMatchObject({ processRef: first.processRef });
  expect(receipts[1]!.event.data).toMatchObject({ processRef: second.processRef,
    observedAt: second.observedAt });
  expect(await publicationStatus(setup)).toMatchObject({ status: 'ready',
    observedAt: second.observedAt });
  expect(await replacement.observe()).not.toBeNull();
  expect(await memberReceipts(setup)).toEqual(receipts);
  await setup.nats.seed([envelope('test', 'mcp-alpha', 'mcp.server_unpublished',
    { serverId: 'alpha', unpublishedBy: 'admin' })]);
  expect(await replacement.observe()).toBeNull();
}
it('records one exact live observation; replay and another process cannot acknowledge',
  recordsOnlyLiveAcknowledgement);

async function sends(setup: Awaited<ReturnType<typeof fixture>>, method: string,
  extra: string[]) {
  const content = '{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"read"}}';
  const headers = ['content-length', String(Buffer.byteLength(content)),
    'host', 'localhost', 'authorization', `Bearer ${setup.pass}`,
    'content-type', 'application/json',
    'mcp-protocol-version', '2026-07-28', 'x-request-id', 'fixture', ...extra];
  return new Promise<number>(send);
  function send(resolve: (status: number) => void, reject: (error: Error) => void) {
    const options = { hostname: '127.0.0.1', port: setup.options.settings.port,
      path: '/mcp/alpha/installed', method, headers, signal: AbortSignal.timeout(2000) };
    function received(response: import('node:http').IncomingMessage) {
      response.resume();
      response.on('end', completed);
      function completed() {
        resolve(response.statusCode!);
      }
    }
    const outgoing = request(options, received);
    outgoing.on('error', reject);
    outgoing.end(content);
  }
}

async function enforcesRenderedRules() {
  const setup = await fixture();
  await expect.poll(setup.acknowledged, { timeout: 5000 }).toBeUndefined();
  const allowed = ['mcp-method', 'tools/call', 'mcp-name', 'read'];
  expect(await sends(setup, 'POST', allowed)).toBe(200);
  function dispatched(item: typeof setup.traffic[number]) {
    return item.path.startsWith('/dispatch');
  }
  expect(setup.traffic.filter(dispatched)).toHaveLength(1);
  const refused = [[], ['mcp-name', 'read'], ['mcp-method', 'tools/call'],
    ['mcp-method', 'tools/list', 'mcp-name', 'read'],
    ['mcp-method', 'tools/call', 'mcp-name', 'delete'],
    ['mcp-method', 'tools/call', 'mcp-name', 'unreviewed'],
    [...allowed, 'mcp-name', 'read'], [...allowed, 'mcp-name', ''],
    [...allowed, 'mcp-method', 'tools/call'], [...allowed, 'mcp-method', '']];
  for (const headers of refused) {
    expect(await sends(setup, 'POST', headers)).toBeGreaterThanOrEqual(400);
  }
  for (const method of ['GET', 'HEAD', 'OPTIONS', 'PUT', 'PATCH', 'DELETE']) {
    expect(await sends(setup, method, allowed)).toBeGreaterThanOrEqual(400);
  }
  expect(setup.traffic.filter(dispatched)).toHaveLength(1);
  const identity = { 'x-opencrane-gateway-generation': '1',
    'x-opencrane-record-digest': setup.record.recordDigest, 'x-opencrane-server-id': 'alpha',
    'x-opencrane-connection-id': 'installed', 'x-opencrane-review-revision': String(setup.record.members[0]!.entry.reviewRevision) };
  const permitHeader = 'x-opencrane-mcp-permit';
  const clientCanary = 'CLIENT-HEADER-CANARY';
  for (const copies of [1, 2]) {
    const spoofed = [...allowed, 'x-private-canary', clientCanary, permitHeader, clientCanary];
    for (const name of Object.keys(identity)) {
      for (let index = 0; index < copies; index++) {
        spoofed.push(name, clientCanary);
      }
    }
    expect(await sends(setup, 'POST', spoofed)).toBe(200);
    expect(setup.traffic.at(-2)!.headers).toMatchObject(identity);
  }
  const outbound = setup.traffic.filter(dispatched);
  const issuedPermit = 'fixture-permit';
  for (const item of outbound) {
    assert.equal(item.headers[permitHeader], issuedPermit);
    expect(Object.keys(item.headers).sort()).toEqual(['accept', 'content-length', 'content-type',
      'host', 'mcp-method', 'mcp-name', 'mcp-protocol-version', permitHeader, 'x-request-id']);
  }
  const evidence = JSON.stringify([await readFile(setup.options.configFile, 'utf8'),
    setup.traffic, setup.logs]);
  for (const canary of ['KEY-FILE-CANARY', clientCanary, 'CATALOGUE-CANARY']) {
    expect(evidence).not.toContain(canary);
  }
}
it('enforces reviewed rules before an allow-all stub and removes spoofed identity headers',
  enforcesRenderedRules);

async function rejectsStaleOrWrongWitnesses() {
  const setup = await fixture();
  await expect.poll(setup.acknowledged, { timeout: 5000 }).toBeUndefined();
  const { recordDigest: _oldDigest, ...previous } = setup.record;
  const saved = { ...previous, generation: 2, changeRef: 'second' };
  const next = { ...saved, recordDigest: publicationDigest(saved) };
  await setup.nats.seed([envelope('test', 'gateway-config-test',
    'gateway.configuration_requested', next)]);
  const settings = { ...setup.options.settings, keyFile: `${setup.options.configFile}.missing` };
  const rejectedDelivery = gatewayDelivery({ ...setup.options, settings });
  await rejectedDelivery.deliver(next);
  function rejected() {
    expect(setup.logs.join('')).toContain('Failed to reload config');
  }
  await expect.poll(rejected, { timeout: 5000 }).toBeUndefined();
  expect(await sends(setup, 'POST', ['mcp-method', 'tools/call', 'mcp-name', 'read'])).toBe(200);
  expect(await rejectedDelivery.observe()).toBeNull();
  expect(await publicationStatus(setup)).toMatchObject({ status: 'applying',
    stage: 'observation', reason: 'not_observed', generation: 2 });
  const late = new Date(Date.now() + 30_001);
  expect(await publicationStatus(setup, late)).toMatchObject({ status: 'unknown',
    stage: 'observation', reason: 'deadline' });
  expect(await setup.delivery.observe()).toBeNull();
  await setup.nats.seed([envelope('test', 'mcp-alpha', 'mcp.server_unpublished',
    { serverId: 'alpha', unpublishedBy: 'admin' })]);
  expect(await setup.delivery.observe()).toBeNull();
  expect(await gatewayConfigurationCurrent(setup.nats.store, 'test', setup.record)).toBe(false);
  expect(await history(setup.nats.store, 'gateway-config-test', 'test')).toHaveLength(3);
  expect(await publicationStatus(setup)).toMatchObject({ status: 'disabled' });
}
it('keeps old routes on rejected reload and refuses acknowledgement after withdrawal',
  rejectsStaleOrWrongWitnesses);

async function wrongWitness() {
  const setup = await fixture();
  const bytes = await readFile(setup.options.configFile, 'utf8');
  for (const field of ['generation', 'recordDigest', 'configDigest', 'processRef']) {
    const pattern = new RegExp(String.raw`(\\"${field}\\":)(\\"[^"]+\\"|[0-9]+)`, 'u');
    const changed = bytes.replace(pattern, '$1null');
    expect(changed).not.toBe(bytes);
    const sibling = `${setup.options.configFile}.wrong`;
    await writeFile(sibling, changed, { mode: 0o600 });
    await rename(sibling, setup.options.configFile);
    // Read the real control response before asking the delivery module to accept it.
    const path = /\/configuration\/1\/[a-f0-9-]+/u.exec(bytes)![0];
    async function wrongServes() {
      const response = await fetch(`http://127.0.0.1:${setup.options.controlPort}${path}`,
        { signal: AbortSignal.timeout(1000) });
      expect(await response.text()).toContain(`"${field}":null`);
    }
    await expect.poll(wrongServes, { timeout: 5000 }).toBeUndefined();
    expect(await setup.delivery.observe()).toBeNull();
  }
  expect(await history(setup.nats.store, 'gateway-config-test', 'test')).toHaveLength(1);
}
it('refuses wrong generation, either digest or process identity from the live listener', wrongWitness);

async function waitForDeliveredWitness(setup: Awaited<ReturnType<typeof fixture>>) {
  const bytes = await readFile(setup.options.configFile, 'utf8');
  const path = /\/configuration\/1\/[a-f0-9-]+/u.exec(bytes)![0];
  async function servesWitness() {
    const url = `http://127.0.0.1:${setup.options.controlPort}${path}`;
    const response = await fetch(url, { signal: AbortSignal.timeout(1000) });
    expect(response.status).toBe(200);
    const segments = path.split('/');
    const expected = { generation: 1, recordDigest: setup.record.recordDigest,
      processRef: segments.at(-1) };
    expect(await response.json()).toMatchObject(expected);
  }
  await expect.poll(servesWitness, { timeout: 5000 }).toBeUndefined();
}

const observationRaces = [
  { change: 'withdrawal', during: 'source read', cached: false },
  { change: 'preparation', during: 'source read', cached: false },
  { change: 'withdrawal', during: 'readback', cached: false },
  { change: 'preparation', during: 'readback', cached: false },
  { change: 'child exit', during: 'readback', cached: false },
  { change: 'replacement delivery', during: 'readback', cached: false },
  { change: 'withdrawal', during: 'source read', cached: true },
] as const;

async function refusesObservationRace(race: typeof observationRaces[number]) {
  const setup = await fixture();
  let armed = false;
  let changed = false;
  const append = setup.options.store.append.bind(setup.options.store);
  async function* readStream(subject: string, from = 1, deadline = Infinity) {
    const rows = [];
    for await (const row of setup.options.store.readStream(subject, from, deadline)) {
      rows.push(row);
    }
    if (armed && race.during === 'source read' && subject === 'mcp-alpha') {
      await change();
    }
    yield* rows;
  }
  const store = { append, readStream, head, readEvent };
  const options = { ...setup.options, store };
  const delivery = gatewayDelivery(options);
  async function change() {
    changed = true;
    armed = false;
    if (race.change === 'withdrawal') {
      const event = envelope('test', 'mcp-alpha', 'mcp.server_unpublished',
        { serverId: 'alpha', unpublishedBy: 'admin' });
      await setup.nats.seed([event]);
    } else if (race.change === 'preparation') {
      const { recordDigest: _digest, ...previous } = setup.record;
      const saved = { ...previous, generation: 2, changeRef: 'second' };
      const record = { ...saved, recordDigest: publicationDigest(saved) };
      const event = envelope('test', 'gateway-config-test',
        'gateway.configuration_requested', record);
      await setup.nats.seed([event]);
    } else if (race.change === 'child exit') {
      await setup.gateway.stop('SIGKILL');
    } else {
      await delivery.deliver(setup.record);
    }
  }
  async function head(subject?: string) {
    const position = await setup.options.store.head(subject);
    return position;
  }
  async function readEvent(sequence: number) {
    const row = await setup.options.store.readEvent(sequence);
    if (armed && race.during === 'readback' &&
        row.event.type === 'gateway.configuration_observed') {
      await change();
    }
    return row;
  }
  await delivery.deliver(setup.record);
  await waitForDeliveredWitness(setup);
  if (race.cached) {
    expect(await delivery.observe()).not.toBeNull();
  }
  armed = true;
  const receipt = await delivery.observe();
  expect(changed).toBe(true);
  expect(receipt).toBeNull();
  expect(await memberReceipts(setup)).toHaveLength(race.cached ? 1 : 0);
  if (race.change === 'withdrawal' || race.change === 'preparation') {
    expect(await gatewayConfigurationCurrent(setup.nats.store, 'test', setup.record)).toBe(false);
    expect(await delivery.observe()).toBeNull();
  }
  const rows = await history(setup.nats.store, 'gateway-config-test', 'test');
  function observed(row: typeof rows[number]) {
    return row.event.type === 'gateway.configuration_observed';
  }
  const observations = rows.filter(observed);
  if (race.change === 'preparation' && race.during === 'source read') {
    expect(observations).toHaveLength(0);
  } else {
    expect(observations).toHaveLength(1);
  }
}
it.each(observationRaces)(
  'refuses $change during $during (saved receipt: $cached)', refusesObservationRace);

async function replacesPrivateFile() {
  const setup = await fixture();
  const before = await stat(setup.options.configFile);
  expect(before.mode & 0o777).toBe(0o600);
  await setup.delivery.deliver(setup.record);
  const after = await stat(setup.options.configFile);
  expect(after.mode & 0o777).toBe(0o600);
  expect(after.ino).not.toBe(before.ino);
  await waitForDeliveredWitness(setup);
}
it('replaces the delivered file with a new private inode', replacesPrivateFile);

async function refusesUnavailableDelivery() {
  const setup = await fixture();
  const unspawnedOptions = { ...setup.options, child: new ChildProcess() };
  const unspawned = gatewayDelivery(unspawnedOptions);
  await expect(unspawned.deliver(setup.record)).rejects.toThrow('Gateway delivery unavailable');
  const first = setup.delivery.deliver(setup.record);
  const second = setup.delivery.deliver(setup.record);
  await expect(second).rejects.toThrow('Gateway delivery unavailable');
  await first;
  await setup.gateway.stop('SIGKILL');
  await expect(setup.delivery.deliver(setup.record)).rejects.toThrow('Gateway delivery unavailable');
}
it('refuses delivery to an unspawned or stopped child and during another write',
  refusesUnavailableDelivery);

async function refusesInvalidControlPort() {
  const setup = await fixture();
  const before = await readFile(setup.options.configFile);
  for (const controlPort of [0, -1, 65536, 1.5]) {
    const options = { ...setup.options, controlPort };
    const delivery = gatewayDelivery(options);
    await expect(delivery.deliver(setup.record)).rejects.toThrow(/^Gateway delivery unavailable$/u);
    expect(await readFile(setup.options.configFile)).toEqual(before);
  }
  const configFile = `${setup.options.configFile}/SECRET-PATH-CANARY`;
  const options = { ...setup.options, configFile };
  const delivery = gatewayDelivery(options);
  await expect(delivery.deliver(setup.record)).rejects.toThrow(/^Gateway delivery unavailable$/u);
  expect(await delivery.observe()).toBeNull();
}
it('rejects invalid control ports and hides file error details', refusesInvalidControlPort);

async function restrictsDeliveredControlRoute() {
  const setup = await fixture();
  await waitForDeliveredWitness(setup);
  const bytes = await readFile(setup.options.configFile, 'utf8');
  const path = /\/configuration\/1\/[a-f0-9-]+/u.exec(bytes)![0];
  const url = `http://127.0.0.1:${setup.options.controlPort}${path}`;
  const wrongPath = await fetch(`${url}/extra`);
  expect(wrongPath.status).toBe(404);
  await wrongPath.text();
  const wrongMethod = await fetch(url, { method: 'POST' });
  expect(wrongMethod.status).toBe(404);
  await wrongMethod.text();
  const wrongListener = await fetch(`http://127.0.0.1:${setup.options.settings.port}${path}`);
  expect(wrongListener.status).toBe(404);
  await wrongListener.text();
  for (const spoofed of [false, true]) {
    const headers: Record<string, string> = {};
    if (spoofed) {
      headers['host'] = '127.0.0.1';
      headers['x-forwarded-for'] = '127.0.0.1';
      headers['forwarded'] = 'for=127.0.0.1';
    }
    await new Promise<void>(send);
    function send(resolve: () => void, reject: (error: unknown) => void) {
      const options = { localAddress: '127.0.0.2', headers };
      const outgoing = request(url, options, received);
      function received(response: import('node:http').IncomingMessage) {
        let body = '';
        function chunk(value: Buffer) {
          body += value.toString('utf8');
        }
        function completed() {
          try {
            expect(response.statusCode).toBe(403);
            expect(body).not.toContain(setup.record.recordDigest);
            resolve();
          } catch (error) {
            reject(error);
          }
        }
        response.on('data', chunk);
        response.on('end', completed);
      }
      outgoing.on('error', reject);
      outgoing.end();
    }
  }
}
it('restricts the delivered witness to its exact GET path, listener and source address',
  restrictsDeliveredControlRoute);

function validatesObservationFields() {
  const valid = { generation: 1, recordDigest: 'a'.repeat(64), configDigest: 'b'.repeat(64),
    processRef: '00000000-0000-4000-8000-000000000001', outcome: 'loaded',
    observedAt: '2026-10-14T00:00:00.000Z' };
  expect(gatewayObservationSchema.safeParse(valid).success).toBe(true);
  const invalid = [
    { generation: 0 }, { generation: -1 }, { generation: 1.5 },
    { recordDigest: 'a'.repeat(63) }, { recordDigest: 'z'.repeat(64) },
    { configDigest: 'b'.repeat(63) }, { configDigest: 'z'.repeat(64) },
    { processRef: 'not-a-uuid' }, { observedAt: 'yesterday' },
    { outcome: 'ready' }, { extra: true },
  ];
  for (const fields of invalid) {
    const candidate = { ...valid, ...fields };
    expect(gatewayObservationSchema.safeParse(candidate).success).toBe(false);
  }
}
it('rejects malformed observation fields and unknown fields', validatesObservationFields);

async function memberReceipts(setup: Awaited<ReturnType<typeof fixture>>) {
  const rows = await history(setup.nats.store, 'mcp-alpha', 'test');
  function receipt(row: typeof rows[number]) {
    return row.event.type === 'mcp.configuration_observed';
  }
  return rows.filter(receipt);
}

async function savesOneReceiptPerObservation() {
  const setup = await fixture();
  await waitForDeliveredWitness(setup);
  const original = await history(setup.nats.store, 'mcp-alpha', 'test');
  const before = toolPolicyFromRows(original);
  await Promise.all([setup.delivery.observe(), setup.delivery.observe()]);
  await expect.poll(setup.acknowledged, { timeout: 5000 }).toBeUndefined();
  const receipts = await memberReceipts(setup);
  expect(receipts).toHaveLength(1);
  const member = setup.record.members[0]!;
  expect(receipts[0]!.event.data).toMatchObject({ serverId: 'alpha',
    changeRef: member.changeRef, fragmentDigest: member.fragmentDigest,
    reviewRevision: member.entry.reviewRevision, sourceSequence: member.sourceSequence,
    generation: 1, recordDigest: setup.record.recordDigest });
  const after = toolPolicyFromRows(await history(setup.nats.store, 'mcp-alpha', 'test'));
  expect(after).toMatchObject({ policyRevision: before.policyRevision,
    reviewRevision: before.reviewRevision, published: true,
    configurationObservation: receipts[0]!.event.data });
  expect(await gatewayConfigurationCurrent(setup.nats.store, 'test', setup.record)).toBe(true);
  const bravoEntry = { ...member.entry, serverId: 'bravo' };
  const eventFields = z.record(z.string(), z.json());
  for (const row of original) {
    const fields = eventFields.parse(row.event.data);
    let data: EventPayload = { ...fields, serverId: 'bravo' };
    if (row.event.type === 'mcp.server_reviewed') {
      data = { ...data, policyRevision: await setup.nats.store.head('mcp-bravo') };
    }
    if (row.event.type === 'mcp.server_published') {
      const position = await setup.nats.store.head('mcp-bravo');
      bravoEntry.reviewRevision = position;
      data = { ...data, commandId: 'publish-bravo', expectedSequence: position,
        reviewRevision: position, fragmentDigest: publicationDigest(bravoEntry) };
    }
    const event = envelope('test', 'mcp-bravo', row.event.type, data);
    event.principal = row.event.principal;
    await setup.nats.seed([event]);
  }
  const next = await prepareGatewayConfiguration(setup.nats.store, 'test', 'bravo', 'publish-bravo');
  await setup.delivery.deliver(next);
  await expect.poll(setup.acknowledged, { timeout: 5000 }).toBeUndefined();
  const later = await memberReceipts(setup);
  expect(later).toHaveLength(2);
  expect(later[0]).toEqual(receipts[0]);
  expect(later[1]!.event.data).toMatchObject({ changeRef: member.changeRef,
    generation: 2, recordDigest: next.recordDigest, sourceSequence: member.sourceSequence });
  expect(await publicationStatus(setup)).toMatchObject({ status: 'ready', generation: 2 });
  expect(await setup.delivery.observe()).not.toBeNull();
  expect(await memberReceipts(setup)).toEqual(later);
  const bravo = toolPolicyFromRows(await history(setup.nats.store, 'mcp-bravo', 'test'));
  expect(bravo.configurationObservation).toMatchObject({ changeRef: 'publish-bravo', generation: 2 });
}
it('saves one receipt per observation under concurrent probes and carried publications',
  savesOneReceiptPerObservation);

async function recoversLostMemberReply() {
  const setup = await fixture();
  let lost = false;
  async function append(command: Parameters<typeof setup.options.store.append>[0]) {
    const result = await setup.options.store.append(command);
    const eventType = appendEventSchema.parse(command.event).type;
    if (!lost && eventType === 'mcp.configuration_observed') {
      lost = true;
      throw new Error('Lost receipt reply');
    }
    return result;
  }
  const store = { append, head: setup.options.store.head.bind(setup.options.store),
    readStream: setup.options.store.readStream.bind(setup.options.store),
    readEvent: setup.options.store.readEvent.bind(setup.options.store) };
  const delivery = gatewayDelivery({ ...setup.options, store });
  await delivery.deliver(setup.record);
  await waitForDeliveredWitness(setup);
  expect(await delivery.observe()).toBeNull();
  expect(lost).toBe(true);
  const receipts = await memberReceipts(setup);
  expect(receipts).toHaveLength(1);
  expect(await delivery.observe()).not.toBeNull();
  expect(await memberReceipts(setup)).toEqual(receipts);
}
it('recovers a saved member receipt after its append reply is lost', recoversLostMemberReply);

function validatesMemberReceipt() {
  const schema = getEventDefinition('mcp.configuration_observed')?.dataSchema;
  expect(schema).toBeDefined();
  const valid = { serverId: 'alpha', changeRef: 'publish-alpha', reviewRevision: 3,
    sourceSequence: 4, fragmentDigest: 'a'.repeat(64), generation: 1,
    recordDigest: 'b'.repeat(64), configDigest: 'c'.repeat(64),
    processRef: '00000000-0000-4000-8000-000000000001', observedAt: new Date().toISOString() };
  expect(schema!.safeParse(valid).success).toBe(true);
  const invalid = [{ serverId: '' }, { changeRef: '' }, { reviewRevision: 0 },
    { sourceSequence: -1 }, { generation: 1.5 }, { fragmentDigest: 'bad' },
    { recordDigest: 'z'.repeat(64) }, { configDigest: 'bad' }, { processRef: 'bad' },
    { observedAt: 'yesterday' }, { commandId: 'forbidden' }, { extra: true }];
  for (const fields of invalid) {
    expect(schema!.safeParse({ ...valid, ...fields }).success).toBe(false);
  }
}
it('checks every member receipt field and rejects extra fields', validatesMemberReceipt);

async function rebuildsReceiptsWithoutEffects() {
  const setup = await fixture();
  const storage = await databases();
  async function closeStorage() {
    await storage.close();
  }
  onTestFinished(closeStorage);
  await expect.poll(setup.acknowledged, { timeout: 5000 }).toBeUndefined();
  const logger = createLogger('receipt-replay', { level: 'silent' });
  const runner = new ProjectionRunner(pgDb(storage.queue), setup.nats.reader, logger);
  await runner.initialise(mcpCatalogue);
  await runner.run(mcpCatalogue);
  const before = await storage.queue.query<{ policy: unknown }>('SELECT policy FROM mcp_catalogue');
  const receipts = await memberReceipts(setup);
  expect(before.rows[0]?.['policy']).toMatchObject({
    configurationObservation: receipts[0]!.event.data, published: true });
  const status = await readPublication(pgDb(storage.queue), 'test', 'alpha');
  expect(status).toMatchObject({ status: 'ready' });
  const position = await setup.nats.store.head();
  const bytes = await readFile(setup.options.configFile);
  const inode = (await stat(setup.options.configFile)).ino;
  const probe = vi.spyOn(globalThis, 'fetch');
  function restoreProbes() {
    vi.restoreAllMocks();
  }
  onTestFinished(restoreProbes);
  const replay = gatewayDelivery({ ...setup.options, mode: 'replay' });
  await replay.deliver(setup.record);
  expect(await replay.observe()).toBeNull();
  expect(probe).not.toHaveBeenCalled();
  probe.mockRestore();
  const execute = promisify(execFile);
  const env = { ...process.env, ...setup.nats.env('projection'),
    DATABASE_URL: storage.queue.options.connectionString };
  const result = await execute('npm', ['run', 'replay', '--', 'mcp-catalogue', '--verify'],
    { env, timeout: 10_000 });
  expect(result.stdout).toContain('rebuilt state matched the live projection');
  expect(await readPublication(pgDb(storage.queue), 'test', 'alpha')).toEqual(status);
  expect((await storage.queue.query<{ policy: unknown }>('SELECT policy FROM mcp_catalogue')).rows).toEqual(before.rows);
  expect(await setup.nats.store.head()).toBe(position);
  expect(await readFile(setup.options.configFile)).toEqual(bytes);
  expect((await stat(setup.options.configFile)).ino).toBe(inode);
}
it('rebuilds member receipts with the replay CLI without delivery or new events',
  rebuildsReceiptsWithoutEffects);

async function changedStateRefusesMemberAppend(change: 'withdrawal' | 'preparation') {
  const setup = await fixture();
  let changed = false;
  async function append(command: Parameters<typeof setup.options.store.append>[0]) {
    const eventType = appendEventSchema.parse(command.event).type;
    if (eventType === 'mcp.configuration_observed') {
      if (change === 'withdrawal') {
        const event = envelope('test', 'mcp-alpha', 'mcp.server_unpublished',
          { serverId: 'alpha', unpublishedBy: 'admin' });
        await setup.nats.seed([event]);
      } else {
        const { recordDigest: _digest, ...previous } = setup.record;
        const saved = { ...previous, generation: 2, changeRef: 'second' };
        const next = { ...saved, recordDigest: publicationDigest(saved) };
        const event = envelope('test', 'gateway-config-test', 'gateway.configuration_requested', next);
        await setup.nats.seed([event]);
      }
      changed = true;
    }
    return setup.options.store.append(command);
  }
  const store = { append, head: setup.options.store.head.bind(setup.options.store),
    readStream: setup.options.store.readStream.bind(setup.options.store),
    readEvent: setup.options.store.readEvent.bind(setup.options.store) };
  const delivery = gatewayDelivery({ ...setup.options, store });
  await delivery.deliver(setup.record);
  await waitForDeliveredWitness(setup);
  expect(await delivery.observe()).toBeNull();
  expect(changed).toBe(true);
  const status = await publicationStatus(setup);
  if (change === 'withdrawal') {
    expect(status).toMatchObject({ status: 'disabled' });
  } else {
    expect(status).toMatchObject({ status: 'applying', generation: 2 });
  }
  expect(await memberReceipts(setup)).toHaveLength(0);
}
it.each(['withdrawal', 'preparation'] as const)(
  'lets a %s refuse the conditional server receipt append', changedStateRefusesMemberAppend);

async function refusesOldDelivery() {
  const setup = await fixture();
  await expect.poll(setup.acknowledged, { timeout: 5000 }).toBeUndefined();
  const { recordDigest: _digest, ...previous } = setup.record;
  const saved = { ...previous, generation: 2, changeRef: 'next' };
  const next = { ...saved, recordDigest: publicationDigest(saved) };
  await setup.nats.seed([envelope('test', 'gateway-config-test',
    'gateway.configuration_requested', next)]);
  await setup.delivery.deliver(next);
  await expect.poll(setup.acknowledged, { timeout: 5000 }).toBeUndefined();
  const bytes = await readFile(setup.options.configFile);
  const position = await setup.nats.store.head();
  await expect(setup.delivery.deliver(setup.record)).rejects.toThrow('Gateway delivery unavailable');
  expect(await readFile(setup.options.configFile)).toEqual(bytes);
  expect(await setup.delivery.observe()).toBeNull();
  expect(await setup.nats.store.head()).toBe(position);
}
it('refuses an older saved record passed directly to delivery without changing the file',
  refusesOldDelivery);

/** Check scheduled failures without mistaking a rejected lease for an authorised delivery. */
async function reportsRejectedLease()
{
  const setup = await fixture();
  const refused = new Error('Lease expired');
  const rejection = 'Lease server unavailable';
  const requireLeader = vi.fn<() => Promise<void>>();
  requireLeader.mockRejectedValueOnce(refused);
  requireLeader.mockRejectedValueOnce(rejection);

  const options = { ...setup.options, requireLeader };
  const worker = gatewayConfigurationWorker(options);
  onTestFinished(worker.close);
  const first = Promise.withResolvers<Error>();
  worker.tick(first.resolve);
  const original = await first.promise;
  assert.strictEqual(original, refused);

  const second = Promise.withResolvers<Error>();
  worker.tick(second.resolve);
  const reported = await second.promise;
  assert.instanceOf(reported, Error);
  assert.strictEqual(reported.cause, rejection);
  assert.isNull(worker.acknowledged());
}

it('reports a rejected lease as an error without dropping the original cause', reportsRejectedLease);

async function reconcilesLatestOnly() {
  const setup = await fixture();
  await expect.poll(setup.acknowledged, { timeout: 5000 }).toBeUndefined();
  const previousRows = await history(setup.nats.store, 'gateway-config-test', 'test');
  const previousObservation = gatewayObservationSchema.parse(previousRows.at(-1)!.event.data);
  const { recordDigest: _digest, ...previous } = setup.record;
  const saved = { ...previous, generation: 2, changeRef: 'latest' };
  const next = { ...saved, recordDigest: publicationDigest(saved) };
  await setup.nats.seed([envelope('test', 'gateway-config-test',
    'gateway.configuration_requested', next)]);
  let leader = true;
  function requireLeader() {
    if (!leader) return Promise.reject(new Error('Leadership lost'));
    return Promise.resolve();
  }
  const options = { ...setup.options, requireLeader };
  const worker = gatewayConfigurationWorker(options);
  expect(worker.acknowledged()).toBeNull();
  onTestFinished(worker.close);
  async function observed() {
    await worker.check();
    const rows = await history(setup.nats.store, 'gateway-config-test', 'test');
    expect(rows.at(-1)!.event.data).toMatchObject({ generation: 2, outcome: 'loaded' });
  }
  setup.faulty.loseNextReply();
  await expect.poll(observed, { timeout: 5000 }).toBeUndefined();
  const oldPath = `/configuration/1/${previousObservation.processRef}`;
  const oldWitness = await fetch(`http://127.0.0.1:${options.controlPort}${oldPath}`,
    { signal: AbortSignal.timeout(1000) });
  expect(oldWitness.status).toBe(404);
  const expectedObservation = { generation: 2, recordDigest: next.recordDigest };
  expect(worker.acknowledged()).toMatchObject(expectedObservation);
  const file = await stat(setup.options.configFile);
  const receipts = await memberReceipts(setup);
  expect(receipts).toHaveLength(2);
  expect(receipts[0]!.event.data).toMatchObject({ generation: 1,
    processRef: previousObservation.processRef });
  expect(receipts[1]!.event.data).toMatchObject(expectedObservation);
  await worker.check();
  expect((await stat(setup.options.configFile)).ino).toBe(file.ino);
  expect(await memberReceipts(setup)).toEqual(receipts);
  leader = false;
  await expect(worker.check()).rejects.toThrow();
  expect((await stat(setup.options.configFile)).ino).toBe(file.ino);
  const replay = gatewayConfigurationWorker({ ...options, mode: 'replay' });
  const position = await setup.nats.store.head();
  await replay.check();
  expect(replay.acknowledged()).toBeNull();
  await worker.close();
  expect(worker.acknowledged()).toBeNull();
  expect(await setup.nats.store.head()).toBe(position);
}
it('reconciles only the latest generation, recovers a lost reply and stops on lost leadership',
  reconcilesLatestOnly);

async function refusesPreparationDuringLeadershipCheck(query: number) {
  const setup = await fixture();
  const before = await readFile(setup.options.configFile);
  let changed = false;
  let queries = 0;
  async function requireLeader() {
    queries++;
    if (queries !== query) return;
    changed = true;
    const { recordDigest: _digest, ...previous } = setup.record;
    const saved = { ...previous, generation: 2, changeRef: 'during-leadership' };
    const next = { ...saved, recordDigest: publicationDigest(saved) };
    const event = envelope('test', 'gateway-config-test', 'gateway.configuration_requested', next);
    await setup.nats.seed([event]);
  }
  const options = { ...setup.options, requireLeader };
  const delivery = gatewayDelivery(options);
  await expect(delivery.deliver(setup.record)).rejects.toThrow('Gateway delivery unavailable');
  expect(changed).toBe(true);
  expect(await readFile(setup.options.configFile)).toEqual(before);
  expect(await gatewayConfigurationCurrent(setup.nats.store, 'test', setup.record)).toBe(false);
  expect(await delivery.observe()).toBeNull();
  expect(await memberReceipts(setup)).toHaveLength(0);
  expect(await history(setup.nats.store, 'gateway-config-test', 'test')).toHaveLength(2);
}
it.each([1, 2])('refuses a generation superseded while leadership query %s waits',
  refusesPreparationDuringLeadershipCheck);

async function losesLeadershipDuringReplacement(query: number) {
  const setup = await fixture();
  const before = await readFile(setup.options.configFile);
  const inode = (await stat(setup.options.configFile)).ino;
  const position = await setup.nats.store.head();
  let checked = false;
  let queries = 0;
  async function requireLeader() {
    queries++;
    if (queries !== query) return;
    const files = await readdir(dirname(setup.options.configFile));
    function sibling(file: string) {
      return file.endsWith('.next');
    }
    expect(files.some(sibling)).toBe(true);
    checked = true;
    throw new Error('Leadership lost during replacement');
  }
  const options = { ...setup.options, requireLeader };
  const delivery = gatewayDelivery(options);
  await expect(delivery.deliver(setup.record)).rejects.toThrow('Gateway delivery unavailable');
  expect(checked).toBe(true);
  expect(await readFile(setup.options.configFile)).toEqual(before);
  expect((await stat(setup.options.configFile)).ino).toBe(inode);
  expect(await delivery.observe()).toBeNull();
  expect(await memberReceipts(setup)).toHaveLength(0);
  expect(await setup.nats.store.head()).toBe(position);
  const files = await readdir(dirname(setup.options.configFile));
  function sibling(file: string) {
    return file.endsWith('.next');
  }
  expect(files.some(sibling)).toBe(false);
}
it.each([1, 2])('keeps the old file and saves no receipt when replacement query %s loses leadership',
  losesLeadershipDuringReplacement);

async function waitsForPreparationLock() {
  const setup = await fixture();
  const bytes = await readFile(setup.options.configFile);
  const db = setup.options.db;
  let release = function releaseLock() {};
  function hold(resolve: () => void) {
    release = resolve;
  }
  const held = new Promise<void>(hold);
  let entered = function enteredLock() {};
  function notify(resolve: () => void) {
    entered = resolve;
  }
  const acquired = new Promise<void>(notify);
  async function prepareWhileLocked() {
    entered();
    await held;
  }
  const preparation = db.lock!('gateway-configuration:test', prepareWhileLocked);
  await acquired;
  const delivery = gatewayDelivery(setup.options);
  function succeeded() {
    return 'delivered';
  }
  function failed(error: unknown) {
    return error instanceof Error ? error.message : 'unknown error';
  }
  const result = delivery.deliver(setup.record).then(succeeded, failed);
  async function waitingLocks() {
    const result = await db.query<{ count: number }>(`SELECT count(*)::int AS count
      FROM pg_locks WHERE locktype = 'advisory' AND NOT granted
      AND database = (SELECT oid FROM pg_database WHERE datname = current_database())`);
    return result.rows[0]!.count;
  }
  try {
    await expect.poll(waitingLocks, { timeout: 2000 }).toBe(1);
    expect(await readFile(setup.options.configFile)).toEqual(bytes);
    const { recordDigest: _digest, ...previous } = setup.record;
    const saved = { ...previous, generation: 2, changeRef: 'locked-preparation' };
    const next = { ...saved, recordDigest: publicationDigest(saved) };
    await setup.nats.seed([envelope('test', 'gateway-config-test',
      'gateway.configuration_requested', next)]);
  } finally {
    release();
    await preparation;
    await result;
  }
  expect(await result).toBe('Gateway delivery unavailable');
  expect(await readFile(setup.options.configFile)).toEqual(bytes);
  expect(await delivery.observe()).toBeNull();
  expect(await memberReceipts(setup)).toHaveLength(0);
}
it('waits for preparation on another database connection and refuses its obsolete file',
  waitsForPreparationLock);

async function delayedDisconnect(connectionString: string) {
  const address = new URL(connectionString);
  const targetHost = address.hostname;
  const targetPort = Number(address.port);
  const sockets = new Set<Socket>();
  function ignoreError() {}
  function forward(client: Socket) {
    const upstream = createConnection({ host: targetHost, port: targetPort });
    sockets.add(client);
    sockets.add(upstream);
    client.on('error', ignoreError);
    upstream.on('error', ignoreError);
    // Keep the client socket open after PostgreSQL has dropped its backend.
    upstream.pipe(client, { end: false });
    function send(bytes: Buffer) {
      if (!upstream.destroyed) upstream.write(bytes);
    }
    client.on('data', send);
  }
  const server = createServer(forward);
  const ready = once(server, 'listening');
  server.listen(0, '127.0.0.1');
  await ready;
  const listening = server.address();
  if (!listening || typeof listening === 'string') throw new Error('Missing proxy port');
  address.hostname = '127.0.0.1';
  address.port = String(listening.port);
  return {
    url: address.href,
    pause() {
      for (const socket of sockets) socket.pause();
    },
    async close() {
      for (const socket of sockets) socket.destroy();
      const closed = once(server, 'close');
      server.close();
      await closed;
    },
  };
}

async function refusesLostGatewayLock() {
  const setup = await fixture();
  const before = await readFile(setup.options.configFile);
  const inode = (await stat(setup.options.configFile)).ino;
  const position = await setup.nats.store.head();
  const proxy = await delayedDisconnect(setup.storage.queue.options.connectionString!);
  function ignoreError() {}
  const connection = connectProjectionDb(proxy.url, ignoreError);
  const competitor = await setup.storage.queue.connect();
  const lockName = 'opencrane:projection:gateway-configuration:test';
  let checks = 0;
  let competingSessionOwnsLock = false;
  async function requireLeader() {
    checks++;
    if (checks !== 2) return;
    const locked = await setup.storage.queue.query<{ pid: number }>(`SELECT pid FROM pg_locks
      WHERE locktype = 'advisory' AND granted
      AND database = (SELECT oid FROM pg_database WHERE datname = current_database())`);
    expect(locked.rows).toHaveLength(1);
    proxy.pause();
    await setup.storage.queue.query('SELECT pg_terminate_backend($1)', [locked.rows[0]!.pid]);
    competingSessionOwnsLock = await acquireGatewayTestLock(competitor, lockName);
    expect(competingSessionOwnsLock).toBe(true);
  }
  const options = { ...setup.options, db: connection.db, requireLeader };
  const delivery = gatewayDelivery(options);
  try {
    await expect(delivery.deliver(setup.record)).rejects.toThrow('Gateway delivery unavailable');
    expect(competingSessionOwnsLock).toBe(true);
    expect(await readFile(setup.options.configFile)).toEqual(before);
    expect((await stat(setup.options.configFile)).ino).toBe(inode);
    expect(await delivery.observe()).toBeNull();
    expect(await memberReceipts(setup)).toHaveLength(0);
    expect(await setup.nats.store.head()).toBe(position);
  } finally {
    await competitor.query('SELECT pg_advisory_unlock(hashtextextended($1, 0))', [lockName]);
    competitor.release();
    await proxy.close();
    await connection.close();
  }
}
it('refuses replacement after the gateway lock session dies with delayed disconnect notification',
  refusesLostGatewayLock);

async function waitsForGatewayLockRelease() {
  const storage = await databases();
  const owner = await storage.queue.connect();
  const competitor = await storage.queue.connect();
  const lockName = 'opencrane:projection:gateway-configuration:test';
  const acquired = await competitor.query<{ pid: number }>('SELECT pg_backend_pid() AS pid');
  const competitorPid = acquired.rows[0]!.pid;
  await owner.query('SELECT pg_advisory_lock(hashtextextended($1, 0))', [lockName]);
  let finished = false;
  function completed(held: boolean) {
    finished = true;
    return held;
  }
  const acquisition = acquireGatewayTestLock(competitor, lockName).then(completed);
  async function waitingOrFinished() {
    const waiting = await storage.queue.query<{ count: number }>(`SELECT count(*)::int AS count
      FROM pg_locks WHERE pid = $1 AND locktype = 'advisory' AND NOT granted`, [competitorPid]);
    return finished || waiting.rows[0]!.count === 1;
  }
  try {
    // Keep the old session alive until PostgreSQL confirms the competitor is waiting.
    await expect.poll(waitingOrFinished, { timeout: 2000 }).toBe(true);
    expect(finished).toBe(false);
    await owner.query('SELECT pg_advisory_unlock(hashtextextended($1, 0))', [lockName]);
    expect(await acquisition).toBe(true);
  } finally {
    await owner.query('SELECT pg_advisory_unlock_all()');
    try {
      await acquisition;
      await competitor.query('SELECT pg_advisory_unlock_all()');
    } finally {
      owner.release();
      competitor.release();
      await storage.close();
    }
  }
}
it('waits for the old gateway lock to be released before continuing the test',
  waitsForGatewayLockRelease);

async function savesReceiptAfterComputerReadiness() {
  const setup = await fixture();
  let injected = false;
  async function append(command: Parameters<typeof setup.options.store.append>[0]) {
    const eventType = appendEventSchema.parse(command.event).type;
    if (eventType === 'mcp.configuration_observed' && !injected) {
      injected = true;
      const data = { assistantId: 'assistant', computerId: 'computer', generation: 1,
        podUid: 'ready-pod', sandboxUid: 'ready-sandbox' };
      const ready = envelope('test', 'computer-computer', 'computer.ready', data);
      await setup.nats.seed([ready]);
    }
    return setup.options.store.append(command);
  }
  const store = { append, head: setup.options.store.head.bind(setup.options.store),
    readStream: setup.options.store.readStream.bind(setup.options.store),
    readEvent: setup.options.store.readEvent.bind(setup.options.store) };
  const delivery = gatewayDelivery({ ...setup.options, store });
  await delivery.deliver(setup.record);
  await waitForDeliveredWitness(setup);
  expect(await delivery.observe()).not.toBeNull();
  expect(injected).toBe(true);
  const receipts = await memberReceipts(setup);
  expect(receipts).toHaveLength(1);
  expect(await publicationStatus(setup)).toMatchObject({ status: 'ready', generation: 1 });
  expect(await delivery.observe()).not.toBeNull();
  expect(await memberReceipts(setup)).toEqual(receipts);
}
it('saves one gateway member receipt despite concurrent computer readiness',
  savesReceiptAfterComputerReadiness);
