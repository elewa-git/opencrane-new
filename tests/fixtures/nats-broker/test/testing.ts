/** @file Provide disposable event stores, connection controls and clocks for integration tests. */
export { freePort } from "@opencrane/nats-network-fixture/ports";
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import type { ChildProcess } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, rm, readFile, writeFile } from "node:fs/promises";
import { connect, createServer, type Socket } from "node:net";
import { resolve } from "node:path";
export { TimeoutError } from "@nats-io/transport-node";
import { TimeoutError, type NatsConnection } from "@nats-io/transport-node";
import { certificates, sharedCertificates } from "@opencrane/nats-network-fixture/certificates";
import { jetstream, jetstreamManager } from "@nats-io/jetstream";
import { wireSubject } from "@opencrane/event-store/contract";
import { getEventDefinition } from "@opencrane/events/event-lookup";
import type { EventEnvelope } from "@opencrane/events-envelope/types";
import { createEventStore, EventStore } from "@opencrane/event-store/jetstream";
import { connectNats } from "@opencrane/event-store-nats-connection";
import { systemClock, type Clock } from "@opencrane/event-store-nats-connection/clock";
import { afterAll, expect, onTestFinished } from "vitest";
import { administratorUser, budgetRole } from "@opencrane/nats-network-fixture/budget";
import type { NatsFixtureOptions } from "./fixture/options.types.ts";

function registerChildCleanup(child: ChildProcess) {
  const killChild = () => {
    if (child.exitCode === null && child.signalCode === null) {
      child.kill("SIGKILL");
    }
  };
  const removeSignalHandlers = () => {
    process.removeListener("SIGTERM", stopChildOnSigterm);
    process.removeListener("SIGINT", stopChildOnSigint);
  };
  function stopChildOnSigterm() {
    killChild();
    process.kill(process.pid, "SIGTERM");
  }
  function stopChildOnSigint() {
    killChild();
    process.kill(process.pid, "SIGINT");
  }
  process.once("SIGTERM", stopChildOnSigterm);
  process.once("SIGINT", stopChildOnSigint);
  child.once("close", removeSignalHandlers);
  if (expect.getState().currentTestName) {
    onTestFinished(killChild);
  } else {
    afterAll(killChild);
  }
}

/** Keep the public port bound while a child service stops and starts behind it. */
export async function tcpProxy(target: () => { host: string; port: number }, host = "127.0.0.1") {
  const sockets = new Set<Socket>();
  const requests = new Set<Socket>();
  const responses = new Set<Socket>();
  let paused = false;
  const server = createServer((socket) => {
    const upstream = connect(target());
    requests.add(socket);
    socket.on("close", () => requests.delete(socket));
    responses.add(upstream);
    upstream.on("close", () => responses.delete(upstream));
    for (const peer of [socket, upstream]) {
      peer.setNoDelay(true);
      sockets.add(peer);
      peer.on("close", () => { sockets.delete(peer); socket.destroy(); upstream.destroy(); });
      peer.on("error", () => { socket.destroy(); upstream.destroy(); });
    }
    socket.pipe(upstream).pipe(socket);
    if (paused) upstream.pause();
  });
  server.listen(0, host);
  await once(server, "listening");
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("No proxy address");
  return {
    port: address.port,
    pauseResponses(this: void, value: boolean) {
      paused = value;
      for (const response of responses) {
        if (value) response.pause(); else response.resume();
      }
    },
    pauseRequests(this: void) {
      for (const request of requests) request.pause();
    },
    dropConnections(this: void) {
      for (const socket of sockets) socket.destroy();
    },
    async close() {
      const closed = once(server, "close");
      server.close();
      for (const socket of sockets) socket.destroy();
      await closed;
    },
  };
}

export function event(
  id: string,
  subject = "member-alice",
  type = "member.joined",
) {
  const definition = getEventDefinition(type);
  if (
    !definition ||
    typeof definition.example !== "object" ||
    definition.example === null
  ) {
    throw new Error("Unknown fixture event");
  }
  const principal: NonNullable<EventEnvelope["principal"]> = { id: "admin", kind: "human" };
  return {
    id,
    commandId: id,
    type,
    source: "test",
    time: "2026-10-01T00:00:00Z",
    subject,
    silo: "test",
    correlation: {},
    principal,
    data: { ...definition.example, memberId: subject.slice("member-".length) },
  };
}

export type AppendEventOptions = Pick<EventEnvelope, 'silo' | 'subject' | 'type' | 'data'> & {
  id?: string;
  source?: EventEnvelope['source'];
  principal?: EventEnvelope['principal'];
  time?: EventEnvelope['time'];
  commandId?: EventEnvelope['commandId'];
};

/** Save fixture data and leave projections to the calling test. */
export async function appendEvent(store: EventStore, options: AppendEventOptions) {
  const { silo, subject, type, data } = options;
  const id = options.id ?? randomUUID();
  const defaults = event(id, subject, type);
  const record = {
    ...defaults, silo, data,
    source: options.source ?? defaults.source,
    principal: options.principal ?? defaults.principal,
    time: options.time ?? defaults.time,
    commandId: options.commandId ?? defaults.commandId,
  };
  const expectedSequence = await store.head(subject);
  const result = await store.append({ event: record, expectedSequence });
  expect(result.status).toBe('appended');
  if (result.status !== 'appended') {
    throw new Error('Fixture event was not appended');
  }
  return { event: record, sequence: result.sequence };
}

const commandUser = 'command';
const projectionUser = 'projection';
const dispatcherUser = 'dispatcher';
const nodeUsers = [commandUser, projectionUser, dispatcherUser, 'computer', 'gateway'];
const loopback = '127.0.0.1';
const jetStreamFile = 'nats.conf';
const noJetStreamFile = 'no-js.conf';
const reconnected = 'reconnect';
const shuttingDown = 'SIGTERM';
const fixtureStream = 'EVENTS';
const shortDuplicateWindowNs = 100_000_000;

/** Set a 100 ms duplicate window on a fresh fixture before publishing its first event. */
export async function shortenDuplicateWindow(connection: NatsConnection): Promise<void>
{
  const manager = await jetstreamManager(connection);
  const update = { duplicate_window: shortDuplicateWindowNs };
  await manager.streams.update(fixtureStream, update);
}

/** Prepare one temporary configuration with the original issuer and server settings. */
async function fixtureFiles(
  directory: string, fresh: boolean, budget: ReturnType<typeof budgetRole>,
)
{
  if (fresh || budget)
    await certificates(directory);
  else
    await sharedCertificates(directory);

  /** Report only the public user key to the NATS process. */
  async function publicKey(role: string)
  {
    const key = await readFile(`${directory}/${role}.pub`, 'utf8');
    return [`NATS_${role.toUpperCase()}_NKEY`, key] as const;
  }

  const reads = nodeUsers.map(publicKey);
  const keys = await Promise.all(reads);
  const installed = await readFile(resolve('infra/nats/nats.conf'), 'utf8');
  const config = budget ? await budget(directory, installed) : installed;
  await writeFile(`${directory}/${jetStreamFile}`, config);
  const withoutStore = config.replace('jetstream { store_dir: $NATS_STORE_DIR }', '');
  const withoutAccount = withoutStore.replace('jetstream: enabled', '');
  // Remove service routes too. Dormant imports otherwise count as responders.
  const disabled = withoutAccount.replace(/^\s*\{ service:.*\n/gm, '');
  await writeFile(`${directory}/${noJetStreamFile}`, disabled);
  return Object.fromEntries(keys);
}

/** Wait for shutdown without exposing the untyped array of child exit arguments. */
async function waitForExit(child: ChildProcess)
{
  await once(child, 'exit');
}

/** Keep the upstream port private until the test server has confirmed readiness. */
function fixtureServer(config: string, env: NodeJS.ProcessEnv, listening: (port: number) => void)
{
  const options = { env };
  const child = spawn(resolve('.tools/nats-server'), ['-c', config], options);
  registerChildCleanup(child);
  const exited = waitForExit(child);
  const started = Promise.withResolvers<void>();
  let output = '';

  /** Wait for both the port number and the broker's startup confirmation. */
  function receive(chunk: Buffer)
  {
    output += chunk.toString();
    const match = /Listening for client connections on 127\.0\.0\.1:(\d+)/.exec(output);
    if (match?.[1] && output.includes('Server is ready')) {
      listening(Number(match[1]));
      started.resolve();
    }
  }

  /** Surface the local broker's diagnostics if it exits before clients can connect. */
  function failed()
  {
    started.reject(new Error(`NATS stopped before ready: ${output}`));
  }

  child.on('error', started.reject);
  child.stderr.on('data', receive);
  child.once('exit', failed);
  return { process: child, exited, ready: started.promise };
}

/** Expose one stable loopback address even when a test replaces its broker process. */
async function fixtureProxy()
{
  let targetPort = 0;

  /** Route each new connection to the most recently started server. */
  function destination()
  {
    return { host: loopback, port: targetPort };
  }

  /** Update the target only after the broker reports its bound address. */
  function listening(port: number)
  {
    targetPort = port;
  }

  const proxy = await tcpProxy(destination);
  return { proxy, listening };
}

/** Publish known-valid fixture events without command retry lookups. */
async function seedEvents(connection: NatsConnection, events: EventEnvelope[])
{
  const js = jetstream(connection);

  /** Keep the expected stream and event identity on each concurrent publish. */
  async function publish(event: EventEnvelope)
  {
    const options = { msgID: event.id, expect: { streamName: fixtureStream } };
    await js.publish(wireSubject(event.subject), JSON.stringify(event), options);
  }

  const writes = events.map(publish);
  await Promise.all(writes);
}

/** Give each temporary client the correct files and close every connection during cleanup. */
function fixtureConnections(directory: string, url: string)
{
  const connections: NatsConnection[] = [];

  /** Give a caller the selected identity's own credentials and reply prefix. */
  function env(identity = commandUser)
  {
    return {
      NATS_URL: url,
      NATS_NKEY_SEED_FILE: `${directory}/${identity}.seed`,
      NATS_INBOX_PREFIX: `_INBOX.${identity}`,
      NATS_CA_FILE: `${directory}/ca.crt`,
      NATS_CERT_FILE: `${directory}/${identity}.crt`,
      NATS_KEY_FILE: `${directory}/${identity}.key`,
    };
  }

  /** Keep track of each connection for cleanup even if the test only uses it once. */
  async function client(identity: string)
  {
    const connection = await connectNats(env(identity));
    connections.push(connection);
    return connection;
  }

  /** Stop all test clients before their server and credentials disappear. */
  async function disconnect()
  {
    for (const current of connections)
      await current.close();
  }

  return { env, client, disconnect };
}

/** Start an isolated NATS server, clients and optional event stream for one test. */
export async function natsFixture(options: NatsFixtureOptions = {})
{
  const { provision = true, freshCertificates = false, clock = systemClock } = options;
  const budget = budgetRole(options.budgetSilo);
  const directory = await mkdtemp(resolve('.tools/nats-test-'));
  const publicKeys = await fixtureFiles(directory, freshCertificates, budget);
  const { proxy, listening } = await fixtureProxy();
  const url = `${loopback}:${proxy.port}`;
  const { env, client, disconnect } = fixtureConnections(directory, url);

  /** Select the same storage directory when restarting a broker during a test. */
  function start(enabled = true)
  {
    const file = enabled ? jetStreamFile : noJetStreamFile;
    const server = {
      ...process.env, ...env('server'), ...publicKeys,
      NATS_LISTEN: '127.0.0.1:-1', NATS_STORE_DIR: `${directory}/store`,
    };
    return fixtureServer(`${directory}/${file}`, server, listening);
  }

  let running = start();
  await running.ready;
  const connection = await client(commandUser);
  const readerConnection = await client(projectionUser);
  const dispatcherConnection = await client(dispatcherUser);
  const readerStore = await createEventStore(readerConnection, clock);
  const store = await createEventStore(connection, clock);

  /** Keep the proxy and temporary directory for a potential restart. */
  async function stop()
  {
    if (running.process.exitCode === null && running.process.signalCode === null) {
      running.process.kill(shuttingDown);
      await running.exited;
    }
  }

  /** Release all fixture resources after the last operation. */
  async function close()
  {
    await disconnect();
    await stop();
    await proxy.close();
    const files = { recursive: true, force: true };
    await rm(directory, files);
  }

  /** Wait for the existing connection to reach the replacement server. */
  async function restart(enabled = true)
  {
    const statuses = connection.status();
    running = start(enabled);
    await running.ready;
    for await (const status of statuses) {
      if (status.type === reconnected)
        break;
    }
  }

  /** Read the dispatcher state from this server without exposing its management client. */
  async function dispatcherInfo()
  {
    const manager = await jetstreamManager(connection);
    return manager.consumers.info(fixtureStream, 'handler-dispatcher');
  }

  /** Use the fixture's command identity to seed known events. */
  function seed(events: EventEnvelope[])
  {
    return seedEvents(connection, events);
  }

  /** Close the administrative connection before returning ordinary clients to a test. */
  async function provisionStream()
  {
    const settings = { replicas: 1 };
    if (!budget)
      return store.ensureStream(settings);
    const administrator = await client(administratorUser);
    try {
      const provisioner = await createEventStore(administrator, clock);
      await provisioner.ensureStream(settings);
    } finally {
      await administrator.close();
    }
  }

  try {
    if (provision)
      await provisionStream();
  } catch (error) {
    await close();
    throw error;
  }

  return {
    store, pauseResponses: proxy.pauseResponses, connection, reader: readerStore,
    dispatcherConnection, env, client, dispatcherInfo, seed, stop, restart, close,
  };
}

export interface ReadCall {
  subject: string;
  fromSequence: number;
  rows: number;
}

/** Count instance reads so append's own history searches are included. */
export function countReads(store: Pick<EventStore, 'readStream'>) {
  const calls: ReadCall[] = [];
  const read = store.readStream.bind(store);
  async function* countedRead(...parameters: Parameters<typeof read>) {
    const [subject, fromSequence = 1] = parameters;
    const call = { subject, fromSequence, rows: 0 };
    calls.push(call);
    for await (const row of read(...parameters)) {
      call.rows++;
      yield row;
    }
  }
  function clear() {
    calls.length = 0;
  }
  store.readStream = countedRead;
  return { calls, clear };
}

export function expectNoWholeReads(calls: ReadCall[], largestAllowed = 20) {
  for (const call of calls) {
    if (call.fromSequence <= 1) {
      expect(call.rows, `Whole-stream read of ${call.subject}`).toBeLessThanOrEqual(largestAllowed);
    }
  }
}

/** Lose a saved publish reply without changing what NATS stores. */
export async function lostReplyStore(connection: NatsConnection) {
  const client = jetstream(connection);
  const manager = await jetstreamManager(connection);
  const store = new EventStore(client, manager);
  const publish = client.publish.bind(client);
  let loseReply = false;
  function loseNextReply() {
    loseReply = true;
  }
  async function dropReply(...args: Parameters<typeof publish>) {
    const acknowledgement = await publish(...args);
    if (loseReply) {
      loseReply = false;
      throw new TimeoutError();
    }
    return acknowledgement;
  }
  client.publish = dropReply;
  return { store, loseNextReply };
}

/** Fail one publish without saving it, then allow retries to reach the real server. */
export async function failingPublishStore(connection: NatsConnection) {
  const client = jetstream(connection);
  const manager = await jetstreamManager(connection);
  const store = new EventStore(client, manager);
  const publish = client.publish.bind(client);
  let beforeFailure: (() => Promise<void>) | undefined;
  let attempts = 0;
  function failNextPublish(callback: () => Promise<void>) {
    beforeFailure = callback;
    attempts = 0;
  }
  async function attemptPublish(...args: Parameters<typeof publish>) {
    attempts += 1;
    const callback = beforeFailure;
    if (callback) {
      beforeFailure = undefined;
      await callback();
      throw new TimeoutError();
    }
    return publish(...args);
  }
  client.publish = attemptPublish;
  function publishAttempts() {
    return attempts;
  }
  return { store, failNextPublish, publishAttempts };
}

export interface ManualClock extends Clock {
  advance(milliseconds: number): void;
}

export function manualClock(started = 0): ManualClock {
  let time = started;
  const sleepers = new Set<() => void>();
  function now() {
    return time;
  }
  function advance(milliseconds: number) {
    if (!Number.isFinite(milliseconds) || milliseconds < 0) {
      throw new Error('Clock advance must be a finite non-negative duration');
    }
    time += milliseconds;
    for (const wake of sleepers) {
      wake();
    }
  }
  function sleep(milliseconds: number, signal?: AbortSignal): Promise<void> {
    const wakeAt = time + Math.max(0, milliseconds);
    return new Promise<void>(wait);
    function wait(resolve: () => void, reject: (reason: unknown) => void) {
      function clean() {
        sleepers.delete(wake);
        signal?.removeEventListener('abort', abort);
      }
      function wake() {
        if (time >= wakeAt) {
          clean();
          resolve();
        }
      }
      function abort() {
        clean();
        reject(signal?.reason);
      }
      if (signal?.aborted) {
        abort();
        return;
      }
      sleepers.add(wake);
      signal?.addEventListener('abort', abort, { once: true });
      wake();
    }
  }
  return { now, advance, sleep };
}
export { substituteStoredContent } from './stored-content.ts';
