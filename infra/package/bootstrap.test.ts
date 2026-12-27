/** @file Exercise the installer and owner setup against real streams and controlled services. */
import { randomUUID } from 'node:crypto';
import { request } from 'node:https';
import { promisify } from 'node:util';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { setTimeout as delay } from 'node:timers/promises';
import { runInNewContext } from 'node:vm';
import { dirname, posix } from 'node:path';
import ts from 'typescript';
import { JetStreamApiError, jetstreamManager, type ConsumerInfo } from '@nats-io/jetstream';
import { expect, it, vi } from 'vitest';
import { connectNats, isEventStoreUnavailable } from '@opencrane/event-store-nats-connection';
import { createEventStore } from '@opencrane/event-store/jetstream';
import { provisionDispatcher } from '@opencrane/handlers-dispatcher';
import { readToolPolicy } from '@opencrane/tools-review/choices';
import { appendEvent, natsFixture } from '@opencrane/nats-broker-fixture';
import { openfga, permissionStore, until } from '@opencrane/authz-fixture';
import { clusterFixture } from '@opencrane/nats-cluster-fixture';
import { waitForClusterStream } from '@opencrane/nats-cluster-fixture/stream';
import { getEventDefinition } from '@opencrane/events/event-lookup';
import { memberInvitedDataSchema, memberJoinedDataSchema } from '@opencrane/events-people-membership';
import { parseEventByType } from '@opencrane/events/parse';
import { memberAuthorisation } from '@opencrane/authz/members';
import { currentMembership, seedDevelopmentOwnership } from '@opencrane/people-ownership/state';
import { installMemoryPolicy } from '@opencrane/tools-catalogue/memory-policy';
import { packageDatabaseRoles, grantPackageReads } from './package-database.ts';

/** Restrict each setup program to the dependencies supplied for that test. */
function fixtureLoader<Modules extends object>(modules: Modules)
{
  function isAvailable(name: string): name is keyof Modules & string
  {
    return Object.hasOwn(modules, name);
  }

  function requireModule(name: string)
  {
    if (!isAvailable(name))
      throw new Error(`Missing setup fixture for ${name}`);

    return modules[name];
  }
  return requireModule;
}

type Bootstrap = {
  provisionEvents(): Promise<void>;
  provisionMemoryPolicy(): Promise<void>;
  bootstrapOwner(owner: typeof binding): Promise<void>;
  main(): Promise<void>;
};
const binding = { silo: 'test', apiUrl: 'http://openfga:8080', storeId: 'store',
  authorizationModelId: 'model' };
const expectedMemoryTools = [
  { name: 'recall', reviewed: true, mode: 'allow', costCents: 0 },
  { name: 'remember', reviewed: true, mode: 'allow', costCents: 0 },
  { name: 'correct', reviewed: true, mode: 'allow', costCents: 0 },
  { name: 'forget', reviewed: true, mode: 'allow', costCents: 0 },
];

function clusterSettings(cluster: Awaited<ReturnType<typeof clusterFixture>>) {
  return {
    NATS_URL: `127.0.0.1:${cluster.peers[0]!.port}`,
    NATS_CA_FILE: `${cluster.directory}/ca.crt`,
    NATS_CERT_FILE: `${cluster.directory}/command.crt`,
    NATS_KEY_FILE: `${cluster.directory}/command.key`,
    NATS_NKEY_SEED_FILE: `${cluster.directory}/command.seed`,
    NATS_INBOX_PREFIX: '_INBOX.command',
  };
}

async function streamInfo(connection: Awaited<ReturnType<typeof connectNats>>) {
  const reply = await connection.request('$JS.API.STREAM.INFO.EVENTS');
  return reply.json<{ config: { num_replicas: number }; created: string;
    state: { consumer_count: number } }>();
}

type DelayedReply = { subject: string; occurrence: number; milliseconds: number };
type MetadataReply = ReturnType<typeof metadataReport> | null;
type ReadinessFixture = {
  replies: MetadataReply[];
  elapsed: number;
  failure?: Error;
  delayedReply?: DelayedReply;
  requestMilliseconds?: number;
};
type PlacementFixture = { failure: Error; refusals: number; attempts: number };

async function bootstrapFixture(env: NodeJS.ProcessEnv, readiness?: ReadinessFixture,
  placement?: PlacementFixture) {
  env = { SILO_ID: 'test', ...env };
  const files = new Map<string, string>();
  const actions: string[] = [];
  const requests: { subject: string; timeout: number | undefined; elapsed: number }[] = [];
  let matchingReplies = 0;
  function finishReply(subject: string) {
    if (!readiness) {
      return;
    }
    readiness.elapsed += readiness.requestMilliseconds ?? 0;
    const delayed = readiness.delayedReply;
    if (delayed && subject === delayed.subject) {
      matchingReplies += 1;
      if (matchingReplies === delayed.occurrence) {
        readiness.elapsed += delayed.milliseconds;
      }
    }
  }
  async function mkdirFixture(path: string, options: { mode: number }) {
    assert.equal(options.mode, 0o700);
    actions.push(path);
  }
  async function writeFixture(path: string, contents: string, options: { mode: number }) {
    assert.equal(options.mode, 0o600);
    actions.push(path);
    files.set(path, contents);
  }
  function executeFixture(program: string, args: string[], options: { env: NodeJS.ProcessEnv },
    callback: (error: null, result: object) => void) {
    assert.equal(program, process.execPath);
    assert.deepEqual(Array.from(args),
      ['--experimental-strip-types', 'infra/dev-stack/owner-bootstrap.ts']);
    assert.equal(options.env['DEV_STACK_DIR'], '/tmp/package-bootstrap');
    assert.equal(options.env['DEV_STACK_ID'], 'owner');
    actions.push('owner command');
    callback(null, {});
  }
  async function connection() {
    actions.push('NATS connection');
    const connected = await connectNats(env);
    if (readiness) {
      const request = connected.request.bind(connected);
      async function requestFixture(...args: Parameters<typeof connected.request>) {
        if (args[0] === 'bootstrap.meta') {
          if (readiness!.failure) {
            throw readiness!.failure;
          }
          const reply = readiness!.replies.shift();
          return { json: () => reply } as Awaited<ReturnType<typeof connected.request>>;
        }
        requests.push({ subject: args[0], timeout: args[2]?.timeout,
          elapsed: readiness!.elapsed });
        if (args[0] === '$JS.API.STREAM.CREATE.EVENTS' && placement) {
          placement.attempts += 1;
          if (placement.attempts <= placement.refusals) {
            finishReply(args[0]);
            throw placement.failure;
          }
        }
        const reply = await request(...args);
        finishReply(args[0]);
        return reply;
      }
      vi.spyOn(connected, 'request').mockImplementation(requestFixture);
    }
    return connected;
  }
  class Pool {
    constructor() {
      actions.push('database');
      throw new Error('Unexpected database access');
    }
  }
  class Clock extends Date {
    static override now() {
      return readiness?.elapsed ?? Date.now();
    }
  }
  async function advanceClock(milliseconds: number) {
    readiness!.elapsed += milliseconds;
  }
  const replacements = {
    './package-database.ts': { packageDatabaseRoles, grantPackageReads },
    'node:assert/strict': assert,
    'node:https': { request },
    'node:util': { promisify },
    '@nats-io/jetstream': { JetStreamApiError },
    '@opencrane/tools-catalogue/memory-policy': { installMemoryPolicy },
    'node:fs/promises': { mkdir: mkdirFixture, writeFile: writeFixture },
    'node:child_process': { execFile: executeFixture },
    '@opencrane/event-store-nats-connection': { connectNats: connection, isEventStoreUnavailable },
    '@opencrane/event-store/jetstream': { createEventStore },
    '@opencrane/handlers-dispatcher': { provisionDispatcher },
    '@opencrane/authz/client': {}, pg: { Pool },
    'node:timers/promises': { setTimeout: readiness ? advanceClock : delay },
  };
  const file = 'infra/package/bootstrap.ts';
  const source = await readFile(file, 'utf8');
  const body = source.slice(0, source.indexOf('await main().catch('));
  const compiled = ts.transpileModule(
    `${body}\nexport { provisionEvents, provisionMemoryPolicy, bootstrapOwner, main };`,
    { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } });
  const exports = {} as Bootstrap;
  const fixtureRequire = fixtureLoader(replacements);
  runInNewContext(compiled.outputText, { exports, require: fixtureRequire,
    process: { env, execPath: process.execPath }, Buffer, console, Date: Clock, setTimeout });
  return { ...exports, files, actions, requests };
}

for (const replicas of ['1', '3']) {
  async function carriesReplicaChoice() {
    const cluster = await bootstrapClusterFixture();
    try {
      const env = { ...clusterSettings(cluster), NATS_REPLICAS: replicas,
        COMMAND_NATS_REPLICAS: replicas, SILO_ID: 'test',
        PROJECTION_DATABASE_URL: 'postgres://fixture' };
      const bootstrap = await bootstrapFixture(env);
      await bootstrap.provisionEvents();
      const connection = await cluster.client(cluster.peers[0]!);
      const stream = await streamInfo(connection);
      expect(stream.config.num_replicas).toBe(Number(replicas));
      const accountReply = await connection.request('$JS.API.INFO');
      expect(accountReply.json<{ streams: number }>().streams).toBe(1);
      const consumerReply = await connection.request('$JS.API.CONSUMER.INFO.EVENTS.handler-dispatcher');
      const consumer = consumerReply.json<ConsumerInfo>();
      expect(consumer.config.num_replicas ?? 0).toBe(0);
      expect(consumer.cluster?.replicas?.length ?? 0).toBe(Number(replicas) - 1);
      const store = await createEventStore(connection);
      await bootstrap.provisionMemoryPolicy();
      const memory = await readToolPolicy(store, 'test', 'memory');
      expect(memory.published).toBe(true);
      expect(memory.tools).toHaveLength(4);
      expect(memory.tools).toMatchObject(expectedMemoryTools);
    } finally {
      await cluster.close();
    }
  }
  it(`bootstrap provisions R${replicas} and lets the dispatcher inherit it`, carriesReplicaChoice);

  async function keepsOwnerReplicaChoice() {
    const env = { NATS_URL: 'tls://nats:4222', NATS_CA_FILE: '/private/ca.crt',
      NATS_CERT_FILE: '/private/command.crt', NATS_KEY_FILE: '/private/command.key',
      NATS_NKEY_SEED_FILE: '/private/command.seed', NATS_INBOX_PREFIX: '_INBOX.command',
      NATS_REPLICAS: replicas, COMMAND_NATS_REPLICAS: replicas,
      PROJECTION_DATABASE_URL: 'postgres://fixture' };
    const bootstrap = await bootstrapFixture(env);
    await bootstrap.bootstrapOwner(binding);
    const settings = bootstrap.files.get('/tmp/package-bootstrap/command.env');
    expect(settings?.split('\n')).toContain(`NATS_REPLICAS=${replicas}`);
    expect(bootstrap.actions.at(-1)).toBe('owner command');
  }
  it(`owner bootstrap keeps R${replicas} in its executed private settings`, keepsOwnerReplicaChoice);
}

const invalidSettings = [
  [undefined, undefined], ['1', undefined], [undefined, '3'],
  ['', ''], ['2', '2'], ['5', '5'], ['03', '03'], ['private-canary', 'private-canary'],
  ['1', '3'], ['3', '1'],
];
for (const [runtime, command] of invalidSettings) {
  async function refusesBeforeWrites() {
    const bootstrap = await bootstrapFixture({ NATS_REPLICAS: runtime,
      COMMAND_NATS_REPLICAS: command });
    const expected = /^Invalid package NATS replica settings$/u;
    await expect(bootstrap.main()).rejects.toThrow(expected);
    await expect(bootstrap.provisionEvents()).rejects.toThrow(expected);
    await expect(bootstrap.bootstrapOwner(binding)).rejects.toThrow(expected);
    expect(bootstrap.actions).toEqual([]);
  }
  it(`bootstrap refuses invalid or conflicting settings ${runtime}/${command}`,
    refusesBeforeWrites);
}

async function preservesExistingStream() {
  const cluster = await bootstrapClusterFixture();
  try {
    const connection = await cluster.client(cluster.peers[0]!);
    const store = await createEventStore(connection);
    await store.ensureStream({ replicas: 1 });
    const before = await streamInfo(connection);
    const bootstrap = await bootstrapFixture({ ...clusterSettings(cluster),
      NATS_REPLICAS: '3', COMMAND_NATS_REPLICAS: '3' });
    await expect(bootstrap.provisionEvents()).rejects.toThrow(/num_replicas/u);
    const after = await streamInfo(connection);
    expect(after.config).toEqual(before.config);
    expect(after.state).toEqual(before.state);
    expect(after.created).toEqual(before.created);
    expect(after.state.consumer_count).toBe(0);
    expect(bootstrap.files.size).toBe(0);
  } finally {
    await cluster.close();
  }
}
it('bootstrap refuses an existing R1 stream without changing it or adding a consumer',
  preservesExistingStream);

async function refusesWhenMetadataNeverBecomesReady() {
  const cluster = await bootstrapClusterFixture();
  try {
    const readiness = { replies: [], elapsed: 0 };
    const bootstrap = await bootstrapFixture({ ...clusterSettings(cluster),
      NATS_REPLICAS: '3', COMMAND_NATS_REPLICAS: '3' }, readiness);
    await expect(bootstrap.provisionEvents()).rejects.toThrow(
      'JetStream did not become ready for R3 within 120000 ms');
    const connection = await cluster.client(cluster.peers[0]!);
    const reply = await connection.request('$JS.API.INFO');
    expect(reply.json<{ streams: number }>().streams).toBe(0);
    expect(bootstrap.files.size).toBe(0);
  } finally {
    await cluster.close();
  }
}
it('bootstrap refuses before creating a stream when metadata readiness expires',
  refusesWhenMetadataNeverBecomesReady);

function metadataReport(leader: string, current: boolean, offline = false) {
  const followers = [
    { name: 'peer-2', current, offline }, { name: 'peer-3', current, offline },
  ];
  return { server: { name: 'peer-1', cluster: 'route-tests' },
    data: { meta_cluster: { leader, replicas: followers } } };
}

async function preparePlacementStatistics(cluster: Awaited<ReturnType<typeof clusterFixture>>) {
  // Prepare real storage statistics before testing readiness with an injected clock.
  const connection = await cluster.client(cluster.peers[0]!);
  const store = await createEventStore(connection);
  await waitForClusterStream(store);
  const manager = await jetstreamManager(connection);
  await manager.streams.delete('EVENTS');
  const deadline = performance.now() + 20_000;
  let streams: number | undefined;
  while (performance.now() < deadline) {
    const remaining = deadline - performance.now();
    const timeout = Math.min(1000, Math.ceil(remaining));
    const reply = await connection.request('$JS.API.INFO', undefined, { timeout });
    streams = reply.json<{ streams: number }>().streams;
    if (streams === 0) {
      break;
    }
    const pollRemaining = deadline - performance.now();
    if (pollRemaining > 0) {
      await delay(Math.min(25, pollRemaining));
    }
  }
  expect(streams, `Setup stream deletion expired; last stream count: ${streams}`).toBe(0);
}

async function bootstrapClusterFixture() {
  const cluster = await clusterFixture();
  try {
    await preparePlacementStatistics(cluster);
    return cluster;
  } catch (error) {
    await cluster.close();
    throw error;
  }
}

function setupSubject(request: { subject: string }) {
  return request.subject;
}

async function waitsUntilMetadataLeaderHasEnoughCurrentPeers() {
  const cluster = await clusterFixture();
  try {
    // Keep the readiness test independent of Raft placing a newly created stream.
    const connection = await cluster.client(cluster.peers[0]!);
    const store = await createEventStore(connection);
    await waitForClusterStream(store);
    const before = await streamInfo(connection);
    expect(before.state.consumer_count).toBe(0);
    const noLeader = metadataReport('', true);
    const missingPeer = metadataReport('peer-1', true);
    missingPeer.data.meta_cluster.replicas.pop();
    const behind = metadataReport('peer-1', false);
    const offline = metadataReport('peer-1', true, true);
    const duplicate = metadataReport('peer-1', true);
    duplicate.data.meta_cluster.replicas[1] = duplicate.data.meta_cluster.replicas[0]!;
    const follower = metadataReport('peer-2', true);
    const ready = metadataReport('peer-1', true);
    const replies = [null, noLeader, missingPeer, behind, offline, duplicate, follower, ready];
    const readiness = { replies, elapsed: 0 };
    const bootstrap = await bootstrapFixture({ ...clusterSettings(cluster),
      NATS_REPLICAS: '3', COMMAND_NATS_REPLICAS: '3' }, readiness);
    await bootstrap.provisionEvents();
    const setupSubjects = bootstrap.requests.map(setupSubject);
    expect(setupSubjects).not.toContain('$JS.API.STREAM.CREATE.EVENTS');
    const stream = await streamInfo(connection);
    expect(stream.created).toBe(before.created);
    expect(stream.config.num_replicas).toBe(3);
    expect(stream.state.consumer_count).toBe(1);
    expect(readiness.replies).toEqual([]);
    expect(readiness.elapsed).toBe(1400);
  } finally {
    await cluster.close();
  }
}
it('bootstrap waits for the metadata leader to report enough current online peers',
  waitsUntilMetadataLeaderHasEnoughCurrentPeers);

async function provisionsStandalone() {
  const fixture = await natsFixture();
  try {
    const bootstrap = await bootstrapFixture({ ...fixture.env(),
      NATS_REPLICAS: '1', COMMAND_NATS_REPLICAS: '1' });
    await bootstrap.provisionEvents();
    const stream = await streamInfo(fixture.connection);
    expect(stream.config.num_replicas).toBe(1);
    expect(stream.state.consumer_count).toBe(1);
  } finally {
    await fixture.close();
  }
}
it('bootstrap provisions a standalone R1 server without a metadata group', provisionsStandalone);

async function preservesReadinessRefusals() {
  const cluster = await bootstrapClusterFixture();
  try {
    const failure = new Error('Monitoring access refused');
    const readiness = { replies: [], elapsed: 0, failure };
    const bootstrap = await bootstrapFixture({ ...clusterSettings(cluster),
      NATS_REPLICAS: '3', COMMAND_NATS_REPLICAS: '3' }, readiness);
    await expect(bootstrap.provisionEvents()).rejects.toBe(failure);
    const connection = await cluster.client(cluster.peers[0]!);
    const reply = await connection.request('$JS.API.INFO');
    expect(reply.json<{ streams: number }>().streams).toBe(0);
    expect(readiness.elapsed).toBe(0);
  } finally {
    await cluster.close();
  }
}
it('bootstrap preserves a readiness refusal without retrying or creating a stream',
  preservesReadinessRefusals);

const peerOffline = 'no suitable peers for placement, peer offline';

function placementRefusal() {
  return new JetStreamApiError({ code: 400, err_code: 10005, description: peerOffline });
}

async function provisionsAfterPlacementStatisticsArrive() {
  const cluster = await bootstrapClusterFixture();
  try {
    const readiness = { replies: [metadataReport('peer-1', true)], elapsed: 0 };
    const placement = { failure: placementRefusal(), refusals: 2, attempts: 0 };
    const bootstrap = await bootstrapFixture({ ...clusterSettings(cluster),
      NATS_REPLICAS: '3', COMMAND_NATS_REPLICAS: '3' }, readiness, placement);
    await bootstrap.provisionEvents();
    const connection = await cluster.client(cluster.peers[0]!);
    const stream = await streamInfo(connection);
    expect(stream.config.num_replicas).toBe(3);
    expect(stream.state.consumer_count).toBe(1);
    expect(placement.attempts).toBe(3);
    expect(readiness.elapsed).toBe(400);
  } finally {
    await cluster.close();
  }
}
it('bootstrap creates R3 when a placement refusal clears before the deadline',
  provisionsAfterPlacementStatisticsArrive);

async function refusesPlacementAtTheOriginalDeadline() {
  const cluster = await bootstrapClusterFixture();
  try {
    const replies: MetadataReply[] = Array<null>(599).fill(null);
    replies.push(metadataReport('peer-1', true));
    const readiness = { replies, elapsed: 0 };
    const placement = { failure: placementRefusal(), refusals: Infinity, attempts: 0 };
    const bootstrap = await bootstrapFixture({ ...clusterSettings(cluster),
      NATS_REPLICAS: '3', COMMAND_NATS_REPLICAS: '3' }, readiness, placement);
    await expect(bootstrap.provisionEvents()).rejects.toThrow(
      'JetStream R3 stream placement refused within 120000 ms bootstrap deadline');
    expect(readiness.elapsed).toBe(120000);
    expect(placement.attempts).toBe(1);
    const connection = await cluster.client(cluster.peers[0]!);
    const reply = await connection.request('$JS.API.INFO');
    expect(reply.json<{ streams: number }>().streams).toBe(0);
    expect(bootstrap.files.size).toBe(0);
  } finally {
    await cluster.close();
  }
}
it('bootstrap refuses persistent placement failures at the original readiness deadline',
  refusesPlacementAtTheOriginalDeadline);

const creationFailures = [
  new Error(peerOffline),
  new Error('timeout'),
  new JetStreamApiError({ code: 403, err_code: 10005, description: peerOffline }),
  new JetStreamApiError({ code: 400, err_code: 10023, description: peerOffline }),
  new JetStreamApiError({ code: 503, err_code: 10008, description: 'JetStream unavailable' }),
  new JetStreamApiError({ code: 400, err_code: 10005,
    description: 'no suitable peers for placement, insufficient storage' }),
];

async function preservesOtherCreationFailures(failure: Error) {
  const cluster = await bootstrapClusterFixture();
  try {
    const readiness = { replies: [metadataReport('peer-1', true)], elapsed: 0 };
    const placement = { failure, refusals: 1, attempts: 0 };
    const bootstrap = await bootstrapFixture({ ...clusterSettings(cluster),
      NATS_REPLICAS: '3', COMMAND_NATS_REPLICAS: '3' }, readiness, placement);
    await expect(bootstrap.provisionEvents()).rejects.toBe(failure);
    expect(placement.attempts).toBe(1);
    expect(readiness.elapsed).toBe(0);
    const connection = await cluster.client(cluster.peers[0]!);
    const reply = await connection.request('$JS.API.INFO');
    expect(reply.json<{ streams: number }>().streams).toBe(0);
  } finally {
    await cluster.close();
  }
}
it.each(creationFailures)('bootstrap preserves other creation failures without retry: %s',
  preservesOtherCreationFailures);

async function refusesR1PlacementWithoutRetry() {
  const fixture = await natsFixture({ provision: false });
  try {
    const readiness = { replies: [metadataReport('peer-1', true)], elapsed: 0 };
    const placement = { failure: placementRefusal(), refusals: 1, attempts: 0 };
    const bootstrap = await bootstrapFixture({ ...fixture.env(),
      NATS_REPLICAS: '1', COMMAND_NATS_REPLICAS: '1' }, readiness, placement);
    await expect(bootstrap.provisionEvents()).rejects.toBe(placement.failure);
    expect(placement.attempts).toBe(1);
    expect(readiness.elapsed).toBe(0);
    const reply = await fixture.connection.request('$JS.API.INFO');
    expect(reply.json<{ streams: number }>().streams).toBe(0);
  } finally {
    await fixture.close();
  }
}
it('bootstrap preserves an R1 placement refusal without retry', refusesR1PlacementWithoutRetry);

const setupDeadlineError = 'JetStream setup exceeded 120000 ms bootstrap deadline';
const consumerSubject = '$JS.API.CONSUMER.CREATE.EVENTS.handler-dispatcher.ev.>';
const lateSetupReplies = [
  { subject: '$JS.API.INFO', occurrence: 1, streams: 0, consumers: 0 },
  { subject: '$JS.API.STREAM.INFO.EVENTS', occurrence: 1, streams: 0, consumers: 0 },
  { subject: '$JS.API.STREAM.CREATE.EVENTS', occurrence: 1, streams: 1, consumers: 0 },
  { subject: '$JS.API.INFO', occurrence: 2, streams: 1, consumers: 0 },
  { subject: consumerSubject, occurrence: 1, streams: 1, consumers: 1 },
];

async function refusesLateSetupReply(testCase: typeof lateSetupReplies[number]) {
  const cluster = await bootstrapClusterFixture();
  try {
    // Keep real NATS replies independent of the injected bootstrap clock.
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const replies: MetadataReply[] = Array<null>(599).fill(null);
    replies.push(metadataReport('peer-1', true));
    const delayedReply = { subject: testCase.subject, occurrence: testCase.occurrence,
      milliseconds: 1000 };
    const readiness = { replies, elapsed: 0, delayedReply };
    const bootstrap = await bootstrapFixture({ ...clusterSettings(cluster),
      NATS_REPLICAS: '3', COMMAND_NATS_REPLICAS: '3' }, readiness);
    await expect(bootstrap.provisionEvents()).rejects.toThrow(setupDeadlineError);
    expect(readiness.elapsed).toBe(120800);
    expect(bootstrap.requests.at(-1)?.subject).toBe(testCase.subject);
    const connection = await cluster.client(cluster.peers[0]!);
    const reply = await connection.request('$JS.API.INFO');
    expect(reply.json<{ streams: number }>().streams).toBe(testCase.streams);
    if (testCase.streams > 0) {
      const stream = await streamInfo(connection);
      expect(stream.state.consumer_count).toBe(testCase.consumers);
    }
    expect(bootstrap.files.size).toBe(0);
  } finally {
    vi.useRealTimers();
    await cluster.close();
  }
}
it.each(lateSetupReplies)('bootstrap refuses a late setup reply: %j', refusesLateSetupReply);

async function boundsEverySetupRequestByRemainingTime() {
  const cluster = await bootstrapClusterFixture();
  try {
    // Keep real NATS replies independent of the injected bootstrap clock.
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const replies: MetadataReply[] = Array<null>(599).fill(null);
    replies.push(metadataReport('peer-1', true));
    const readiness = { replies, elapsed: 0, requestMilliseconds: 20 };
    const bootstrap = await bootstrapFixture({ ...clusterSettings(cluster),
      NATS_REPLICAS: '3', COMMAND_NATS_REPLICAS: '3' }, readiness);
    await bootstrap.provisionEvents();
    expect(bootstrap.requests).toEqual([
      { subject: '$JS.API.INFO', timeout: 200, elapsed: 119800 },
      { subject: '$JS.API.STREAM.INFO.EVENTS', timeout: 180, elapsed: 119820 },
      { subject: '$JS.API.STREAM.CREATE.EVENTS', timeout: 160, elapsed: 119840 },
      { subject: '$JS.API.INFO', timeout: 140, elapsed: 119860 },
      { subject: consumerSubject, timeout: 120, elapsed: 119880 },
    ]);
    expect(readiness.elapsed).toBe(119900);
    const connection = await cluster.client(cluster.peers[0]!);
    const stream = await streamInfo(connection);
    expect(stream.config.num_replicas).toBe(3);
    expect(stream.state.consumer_count).toBe(1);
  } finally {
    vi.useRealTimers();
    await cluster.close();
  }
}
it('bootstrap gives every setup request only the remaining time',
  boundsEverySetupRequestByRemainingTime);

async function refusesLatePlacementWithoutBackoff() {
  const cluster = await bootstrapClusterFixture();
  try {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const replies: MetadataReply[] = Array<null>(599).fill(null);
    replies.push(metadataReport('peer-1', true));
    const delayedReply = { subject: '$JS.API.STREAM.CREATE.EVENTS', occurrence: 1,
      milliseconds: 1000 };
    const readiness = { replies, elapsed: 0, delayedReply };
    const placement = { failure: placementRefusal(), refusals: Infinity, attempts: 0 };
    const bootstrap = await bootstrapFixture({ ...clusterSettings(cluster),
      NATS_REPLICAS: '3', COMMAND_NATS_REPLICAS: '3' }, readiness, placement);
    await expect(bootstrap.provisionEvents()).rejects.toThrow(
      'JetStream R3 stream placement refused within 120000 ms bootstrap deadline');
    expect(readiness.elapsed).toBe(120800);
    expect(placement.attempts).toBe(1);
    expect(bootstrap.requests.at(-1)?.timeout).toBe(200);
    const connection = await cluster.client(cluster.peers[0]!);
    const reply = await connection.request('$JS.API.INFO');
    expect(reply.json<{ streams: number; consumers: number }>()).toMatchObject(
      { streams: 0, consumers: 0 });
  } finally {
    vi.useRealTimers();
    await cluster.close();
  }
}
it('bootstrap refuses a late placement refusal without another wait or request',
  refusesLatePlacementWithoutBackoff);

async function checksPackagedContextImports() {
  const ignore = await readFile('.dockerignore', 'utf8');
  const rules = new Set(ignore.split('\n'));
  const pending = ['infra/package/bootstrap.ts', 'infra/dev-stack/owner-bootstrap.ts',
    'infra/dev-stack/secondary-models.ts'];
  const visited = new Set<string>();
  while (pending.length > 0) {
    const file = pending.pop()!;
    if (visited.has(file)) {
      continue;
    }
    visited.add(file);
    assert.ok(!/(^|\/)tests?\//u.test(file), 'Packaged runtime must not import a test folder');
    if (file.startsWith('infra/dev-stack/')) {
      const message = `Packaged runtime import is outside the Docker context: ${file}`;
      assert.ok(rules.has(`!${file}`), message);
    }
    const source = await readFile(file, 'utf8');
    const options = { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ESNext,
      verbatimModuleSyntax: true };
    const compiled = ts.transpileModule(source, { compilerOptions: options });
    const imports = ts.preProcessFile(compiled.outputText, true, true);
    for (const imported of imports.importedFiles) {
      if (imported.fileName.startsWith('.')) {
        pending.push(posix.join(dirname(file), imported.fileName));
      }
    }
  }
}

it('includes every relative bootstrap and model runtime import in the narrow Docker context',
  checksPackagedContextImports);

async function waitsForDeletedSetupStreamToDisappear() {
  const cluster = await clusterFixture();
  try {
    const connection = await cluster.client(cluster.peers[0]!);
    vi.spyOn(cluster, 'client').mockResolvedValue(connection);
    const request = connection.request.bind(connection);
    let accountReads = 0;
    let deleted = false;
    async function staleFirstAccountCount(...args: Parameters<typeof connection.request>) {
      if (args[0] === '$JS.API.STREAM.DELETE.EVENTS') {
        const reply = await request(...args);
        deleted = true;
        return reply;
      }
      if (deleted && args[0] === '$JS.API.INFO') {
        accountReads += 1;
        if (accountReads === 1) {
          const reply = await request(...args);
          const account = reply.json<{ streams: number }>();
          const staleAccount = { ...account, streams: 1 };
          vi.spyOn(reply, 'json').mockReturnValue(staleAccount);
          return reply;
        }
      }
      return request(...args);
    }
    vi.spyOn(connection, 'request').mockImplementation(staleFirstAccountCount);
    await preparePlacementStatistics(cluster);
    expect(accountReads).toBeGreaterThanOrEqual(2);
  } finally {
    vi.restoreAllMocks();
    await cluster.close();
  }
}
it('waits for the deleted setup stream to disappear from the real account count',
  waitsForDeletedSetupStreamToDisappear);

async function leavesFirstOwnerForTokenClaim() {
  const bootstrap = await bootstrapFixture({ NATS_REPLICAS: '1',
    COMMAND_NATS_REPLICAS: '1', DEV_OWNER_BOOTSTRAP: '0' });
  await bootstrap.bootstrapOwner(binding);
  expect(bootstrap.actions).toEqual([]);
  expect(bootstrap.files.size).toBe(0);
}
it('token installation creates no development owner or owner command files',
  leavesFirstOwnerForTokenClaim);

const memberId = 'jente-rosseel';
const email = 'owner@example.test';
const identity = { issuer: 'https://identity.example.test', subject: 'fixture-subject' };

async function waitsForOwnershipPermission(): Promise<void> {
  const nats = await natsFixture();
  const fga = await openfga();
  try {
    const { binding, auth } = await permissionStore(fga, 'test');
    const principal = { kind: 'human' as const, id: identity.subject };
    const common = { silo: 'test', subject: `member-${memberId}`, principal };
    await appendEvent(nats.store, { ...common, type: 'member.invited', data: {
      memberId, email, role: 'owner', invitedBy: 'dev-only-bootstrap',
      invitationId: 'invite-jente-rosseel',
      invitedIdentity: { issuer: identity.issuer, sub: identity.subject },
      expiresAt: '2099-01-01T00:00:00Z',
    } });
    const joined = await appendEvent(nats.store, { ...common, type: 'member.joined', data: {
      memberId, email, role: 'owner', invitationId: 'invite-jente-rosseel',
      displayName: 'Jente Rosseel',
    } });
    function noSql(): never { throw new Error('Unexpected permission SQL'); }
    await auth.handler.handle(joined.event, { query: noSql });
    expect((await auth.check(memberId, 'owner')).allowed).toBe(true);

    const source = await readFile('infra/dev-stack/owner-bootstrap.ts', 'utf8');
    const compiled = ts.transpileModule(source, { compilerOptions: {
      module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022,
    } });
    async function readEnv(name: string) {
      if (name === 'settings') return { SILO_ID: 'test' };
      if (name === 'binding') return { OPENFGA_API_URL: binding.apiUrl,
        OPENFGA_STORE_ID: binding.storeId, OPENFGA_MODEL_ID: binding.authorizationModelId };
      return {};
    }
    async function readOwnerEmail() { return email; }
    async function readIdentity() { return JSON.stringify({ extraIdentities: [identity] }); }
    async function connectEvents() { return { store: nats.store, close: closeConnection }; }
    async function closeConnection() { /* The fixture owns the NATS connection. */ }
    class Pool {
      async query() { return { rows: [{ member_id: memberId, status: 'joined', role: 'owner' }] }; }
      async end() { /* No database is used by this permission-readiness test. */ }
    }
    const replacements = {
      './config.ts': { readEnv, readOwnerEmail, root: '/fixture' },
      'node:assert/strict': assert,
      'node:crypto': { randomUUID },
      'node:fs/promises': { readFile: readIdentity },
      pg: { Pool },
      '@opencrane/event-store/jetstream': { connectEventStore: connectEvents },
      '@opencrane/events/event-lookup': { getEventDefinition },
      '@opencrane/events-people-membership': { memberInvitedDataSchema, memberJoinedDataSchema },
      '@opencrane/events/parse': { parseEventByType },
      '@opencrane/authz/members': { memberAuthorisation },
      '@opencrane/people-ownership/state': { currentMembership, seedDevelopmentOwnership },
    };
    const fixtureRequire = fixtureLoader(replacements);
    let completed = false;
    function finished() { completed = true; }
    const environment = { process: { env: {} }, require: fixtureRequire, exports: {},
      performance, setTimeout, console };
    const running = runInNewContext(`(async () => { ${compiled.outputText}\n })()`,
      environment) as Promise<void>;
    const completion = running.then(finished);
    async function seededOrCompleted() {
      return completed || await nats.store.head('ownership-test') > 0;
    }
    await until(seededOrCompleted);
    expect(await nats.store.head('ownership-test')).toBeGreaterThan(0);
    expect(completed).toBe(false);
    for await (const row of nats.store.readStream('ownership-test')) {
      assert.equal(await auth.applied(row.event.id), false);
      await auth.handler.handle(row.event, { query: noSql });
    }
    await completion;
    expect(completed).toBe(true);
  } finally {
    await fga.close();
    await nats.close();
  }
}

it('keeps bootstrap incomplete until seeded ownership permissions are applied',
  waitsForOwnershipPermission);


function bootstrapFixtureParses() {
  const argumentsList = ['--check', 'infra/package/bootstrap-runtime-fixture.mjs'];
  function check() {
    execFileSync(process.execPath, argumentsList, { stdio: 'pipe' });
  }
  expect(check).not.toThrow();
}
it('parses the isolated bootstrap fixture before building an image', bootstrapFixtureParses);
