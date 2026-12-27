/** @file Exercise NATS identities against an isolated broker and real permission checks. */

import assert from 'node:assert/strict';
import { X509Certificate } from 'node:crypto';
import { dirname } from "node:path";
import { readFile } from "node:fs/promises";
import { issueCertificate } from "@opencrane/nats-network-fixture/certificates";
import { connect as tcpConnect } from "node:net";
import { afterAll, beforeAll, expect, it, onTestFinished } from "vitest";
import { connect, nkeyAuthenticator, nkeys, PermissionViolationError, type NatsConnection } from "@nats-io/transport-node";
import { AckPolicy, DeliverPolicy, jetstream, jetstreamManager } from "@nats-io/jetstream";
import { connectNats } from "@opencrane/event-store-nats-connection";
import { createEventStore } from "@opencrane/event-store/jetstream";
import { envelope } from '@opencrane/event-store/model-event';
import { budgetWriterRole } from '../src/budget-role.ts';
import { budgetRole } from '@opencrane/nats-network-fixture/budget';
import { event, natsFixture } from "@opencrane/nats-broker-fixture";

let fixture: Awaited<ReturnType<typeof natsFixture>>;
beforeAll(async () => { fixture = await natsFixture(); });
afterAll(async () => { await fixture?.close(); });

async function consumerFixture() {
  const isolated = await natsFixture();
  onTestFinished(isolated.close);
  const manager = await jetstreamManager(isolated.connection);
  for (const role of ['projection', 'dispatcher']) {
    const options = consumerOptions(role);
    await manager.consumers.add('EVENTS', options);
  }
  return isolated;
}

function consumerOptions(role: string) {
  const name = role === 'projection' ? 'projection-members' : 'handler-dispatcher';
  const ackPolicy = role === 'projection' ? AckPolicy.None : AckPolicy.Explicit;
  return {
    durable_name: name,
    filter_subject: 'ev.>',
    ack_policy: ackPolicy,
  };
}

// Core publish errors arrive asynchronously. Assert NATS's actual refusal,
// not just a request timeout (which could also mean a broken test server).
async function refused(connection: NatsConnection, subject: string, operation = "publish", payload = "{}") {
  const statuses = connection.status();
  const refusal = (async () => {
    for await (const status of statuses) {
      if (status.type === "error" && status.error instanceof PermissionViolationError) {
        return status.error;
      }
    }
    throw new Error("Connection ended without a permission refusal");
  })();
  const subscription = operation === "subscription" ? connection.subscribe(subject) : undefined;
  try {
    if (!subscription) connection.publish(subject, payload);
    await expect(refusal).resolves.toMatchObject({ operation, subject });
  } finally {
    subscription?.unsubscribe();
  }
}

it.each(["projection", "dispatcher"])("%s consumes EVENTS but cannot append or change streams", async (identity) => {
  const connection = await fixture.client(identity);
  const reader = await createEventStore(connection);
  const previousHead = await fixture.store.head();
  const command = { ...event(`security-${identity}`, `member-${identity}`), correlation: {} };
  expect(await fixture.store.append({ event: command, expectedSequence: 0 }))
    .toEqual({ status: "appended", sequence: previousHead + 1 });
  // Provisioning is a separate operator step. Readers only bind existing consumers.
  const manager = await jetstreamManager(fixture.connection);
  const name = identity === "projection" ? "projection-members" : "handler-dispatcher";
  await manager.consumers.add("EVENTS", { durable_name: name,
    filter_subject: "ev.>", ack_policy: identity === "projection" ? AckPolicy.None : AckPolicy.Explicit,
    deliver_policy: DeliverPolicy.StartSequence, opt_start_seq: previousHead + 1 });
  const consumer = await jetstream(connection).consumers.get("EVENTS", name);
  const message = await consumer.next({ expires: 1000 });
  expect(message?.seq).toBe(previousHead + 1);
  expect(message?.json()).toEqual(command);
  if (identity === "dispatcher") expect(await message?.ackAck()).toBe(true);
  expect((await Array.fromAsync(reader.readStream(command.subject))).map(({ event }) => event))
    .toEqual([command]);
  const before = (await manager.streams.info("EVENTS")).config;
  for (const subject of [
    "ev.member.attack", "$JS.API.STREAM.CREATE.EVENTS", "$JS.API.STREAM.CREATE.OTHER",
    "$JS.API.STREAM.UPDATE.EVENTS", "$JS.API.STREAM.DELETE.EVENTS",
    "$JS.API.STREAM.PURGE.EVENTS", "$JS.API.STREAM.MSG.DELETE.EVENTS",
    "$JS.API.STREAM.RESTORE.EVENTS", "$JS.API.STREAM.SNAPSHOT.EVENTS",
    "$JS.API.STREAM.INFO.OTHER", "$JS.API.CONSUMER.CREATE.OTHER.attack",
  ]) await refused(connection, subject);
  await refused(connection, "ev.>", "subscription");
  expect(await fixture.store.head()).toBe(previousHead + 1);
  expect((await manager.streams.info("EVENTS")).config).toEqual(before);
  expect((await Array.fromAsync(fixture.store.readStream(command.subject))).map(({ event }) => event))
    .toEqual([command]);
});

it("closes a NATS fixture created inside a test", async () => {
  const testFixture = await natsFixture();
  await testFixture.close();
  expect(testFixture.store).toBeDefined();
});

it.each(["computer", "gateway"])("%s cannot access events or JetStream", async (identity) => {
  const connection = await fixture.client(identity);
  const head = await fixture.store.head();
  for (const subject of ["ev.>", "ev.member.attack", ">", "_INBOX.attack"]) {
    await refused(connection, subject, "subscription");
  }
  for (const subject of [
    "ev.member.attack", "$JS.API.INFO", "$JS.API.STREAM.INFO.EVENTS",
    "$JS.API.STREAM.MSG.GET.EVENTS", "$JS.API.STREAM.CREATE.EVENTS",
    "$JS.API.STREAM.UPDATE.EVENTS", "$JS.API.CONSUMER.CREATE.EVENTS.attack",
    "$JS.API.CONSUMER.MSG.NEXT.EVENTS.attack", "$JS.ACK.EVENTS.attack",
  ]) await refused(connection, subject);
  expect(await fixture.store.head()).toBe(head);
});

it("refuses an unknown identity even with a certificate signed by the trusted CA", async () => {
  await expect(connectNats(fixture.env("unknown"))).rejects.toThrow(/authorization/i);
});

it.each(["DNS", "email", "URI"])("%s SAN cannot select the command role", async (kind) => {
  const directory = dirname(fixture.env().NATS_CERT_FILE);
  const name = `spoof-${kind}`;
  await issueCertificate(directory, name, "/CN=unknown",
    `extendedKeyUsage=clientAuth\nsubjectAltName=${kind}:CN=command\n`);
  const spoof = { ...fixture.env("unknown"),
    NATS_CERT_FILE: `${directory}/${name}.crt`, NATS_KEY_FILE: `${directory}/${name}.key` };
  await expect(connectNats(spoof)).rejects.toThrow(/authorization/i);
  for (const role of ["projection", "dispatcher", "computer", "gateway"]) {
    const connection = await connectNats({ ...fixture.env(role),
      NATS_CERT_FILE: spoof.NATS_CERT_FILE, NATS_KEY_FILE: spoof.NATS_KEY_FILE });
    try { await refused(connection, "ev.member.spoof"); }
    finally { await connection.close(); }
  }
});

it("a command CN, chosen inbox or forged NKey claim cannot grant command rights", async () => {
  const env = fixture.env();
  const options = {
    servers: env.NATS_URL, reconnect: false, timeout: 1000,
    tls: { caFile: env.NATS_CA_FILE, certFile: env.NATS_CERT_FILE,
      keyFile: env.NATS_KEY_FILE, handshakeFirst: true },
  };
  const seed = await readFile(fixture.env("projection").NATS_NKEY_SEED_FILE);
  const connection = await connect({ ...options, inboxPrefix: "_INBOX.command",
    authenticator: nkeyAuthenticator(seed) });
  try {
    await refused(connection, "ev.member.spoof");
    await refused(connection, "_INBOX.command.stolen", "subscription");
  } finally { await connection.close(); }
  await expect(connect(options)).rejects.toThrow(/authorization/i);
  await expect(connect({ ...options, user: "CN=command", pass: "command" }))
    .rejects.toThrow(/authorization/i);
  const command = nkeys.fromSeed(await readFile(env.NATS_NKEY_SEED_FILE));
  try {
    await expect(connect({ ...options, authenticator: (nonce) => ({
      sig: Buffer.from(nkeys.fromSeed(seed).sign(new TextEncoder().encode(nonce))).toString("base64url"),
      nkey: command.getPublicKey(),
    }) })).rejects.toThrow(/authorization/i);
  } finally { command.clear(); }
});

it("refuses a TLS client without credentials", async () => {
  await expect(connect({ servers: fixture.env().NATS_URL,
    tls: { caFile: fixture.env().NATS_CA_FILE, handshakeFirst: true },
    reconnect: false, timeout: 1000 })).rejects.toThrow();
});

it("refuses a server signed by the wrong CA", async () => {
  const other = await natsFixture({ freshCertificates: true });
  try {
    await expect(connectNats({ ...fixture.env(), NATS_CA_FILE: other.env().NATS_CA_FILE }))
      .rejects.toThrow(/certificate|issuer|self.signed/i);
  } finally { await other.close(); }
});

it("refuses plaintext NATS commands before sending protocol information", async () => {
  const address = new URL(`tls://${fixture.env().NATS_URL}`);
  const head = await fixture.store.head();
  const response = await new Promise<string>((resolve, reject) => {
    let data = "";
    const socket = tcpConnect(Number(address.port), address.hostname);
    socket.setTimeout(2000, () => { socket.destroy(); reject(new Error("Plaintext socket stayed open")); });
    socket.on("connect", () => socket.write('CONNECT {}\r\nPUB ev.member.attack 2\r\n{}\r\nPING\r\n'));
    socket.on("data", (chunk: Buffer) => { data += chunk.toString(); });
    socket.on("error", (error: NodeJS.ErrnoException) => { if (error.code !== "ECONNRESET") reject(error); });
    socket.on("close", () => resolve(data));
  });
  expect(response).not.toMatch(/INFO|PONG/);
  expect(await fixture.store.head()).toBe(head);
});

it.each(["NATS_URL", "NATS_CA_FILE", "NATS_CERT_FILE", "NATS_KEY_FILE", "NATS_NKEY_SEED_FILE", "NATS_INBOX_PREFIX"])("fails closed without %s", async (name) => {
  await expect(connectNats({ ...fixture.env(), [name]: "" })).rejects.toThrow(`${name} is required`);
});

it.each(["NATS_KEY_FILE", "NATS_NKEY_SEED_FILE"])("fails closed when %s is absent", async (name) => {
  await expect(connectNats({ ...fixture.env(), [name]: "/nonexistent/nats.key" })).rejects.toThrow();
});

it("fails closed when the NKey seed is malformed", async () => {
  await expect(connectNats({ ...fixture.env(), NATS_NKEY_SEED_FILE: fixture.env().NATS_CERT_FILE }))
    .rejects.toThrow();
});

it("does not accept credentials embedded in a URL", async () => {
  await expect(connectNats({ ...fixture.env(), NATS_URL: "nats://user:password@localhost:4222" }))
    .rejects.toThrow("without credentials");
});

it("limits the command identity's JetStream API access to EVENTS", async () => {
  await refused(fixture.connection, "$JS.API.STREAM.CREATE.OTHER");
  await refused(fixture.connection, "$JS.API.STREAM.INFO.OTHER");
  await refused(fixture.connection, "$JS.API.CONSUMER.CREATE.OTHER.attack");
});

it.each(["projection", "dispatcher"])("%s cannot administer or consume another role's consumers", async (role) => {
  // Create both consumers here so this check also works when tests are shuffled.
  const isolated = await consumerFixture();
  const connection = await isolated.client(role);
  const manager = await jetstreamManager(isolated.connection);
  const own = role === "projection" ? "projection-members" : "handler-dispatcher";
  const other = role === "projection" ? "handler-dispatcher" : "projection-members";
  const before = await Promise.all([own, other].map((name) => manager.consumers.info("EVENTS", name)));
  for (const name of [own, other, "outside", `${role}-arbitrary`]) {
    for (const config of [
      { durable_name: name, filter_subject: "ev.>" },
      { durable_name: name, filter_subject: "ev.member.*", deliver_subject: "_INBOX.command.attack" },
      { durable_name: name, filter_subjects: ["ev.>", "other.>"], deliver_subject: "ev.member.attack" },
    ]) {
      const body = JSON.stringify({ stream_name: "EVENTS", config: { ack_policy: "explicit", ...config } });
      for (const subject of [
        "$JS.API.CONSUMER.CREATE.EVENTS",
        `$JS.API.CONSUMER.CREATE.EVENTS.${name}`,
        `$JS.API.CONSUMER.CREATE.EVENTS.${name}.ev.>`,
        `$JS.API.CONSUMER.DURABLE.CREATE.EVENTS.${name}`,
      ]) await refused(connection, subject, "publish", body);
    }
    await refused(connection, `$JS.API.CONSUMER.DELETE.EVENTS.${name}`);
    await refused(connection, `$JS.API.CONSUMER.RESET.EVENTS.${name}`);
    await refused(connection, `$JS.API.CONSUMER.PAUSE.EVENTS.${name}`);
  }
  for (const subject of [
    `$JS.API.CONSUMER.INFO.EVENTS.${other}`,
    `$JS.API.CONSUMER.MSG.NEXT.EVENTS.${other}`,
    `$JS.ACK.EVENTS.${other}.1.1.1.1.0`,
  ]) await refused(connection, subject);
  await refused(connection, `_INBOX.${role === "projection" ? "dispatcher" : "projection"}.attack`, "subscription");
  const after = await Promise.all([own, other].map((name) => manager.consumers.info("EVENTS", name)));
  expect(after.map(({ config, delivered, ack_floor }) => ({ config, delivered, ack_floor })))
    .toEqual(before.map(({ config, delivered, ack_floor }) => ({ config, delivered, ack_floor })));
  for (const name of ["outside", `${role}-arbitrary`]) {
    await expect(manager.consumers.info("EVENTS", name)).rejects.toMatchObject({ code: 10014 });
  }
});

it.each(["projection", "dispatcher"])("%s cannot route API replies or pulled events into EVENT_CORE", async (role) => {
  const connection = await fixture.client(role);
  const own = role === "projection" ? "projection-members" : "handler-dispatcher";
  const head = await fixture.store.head();
  const trapped = fixture.connection.subscribe("_INBOX.command.trap", { timeout: 500 });
  for (const reply of ["_INBOX.command.trap", "ev.member.injected"]) {
    connection.publish("$JS.API.STREAM.MSG.GET.EVENTS", JSON.stringify({ seq: 1 }), { reply });
    connection.publish(`$JS.API.CONSUMER.MSG.NEXT.EVENTS.${own}`,
      JSON.stringify({ batch: 1, expires: 100_000_000 }), { reply });
  }
  await connection.flush();
  await expect((async () => { for await (const message of trapped) return message; return undefined; })())
    .rejects.toThrow(/timeout/i);
  expect(await fixture.store.head()).toBe(head);
});

async function refusesMetadataMonitoring(role: string) {
  const connection = await fixture.client(role);
  await refused(connection, 'bootstrap.meta');
  await refused(connection, '$SYS.REQ.SERVER.PING.JSZ');
}
it.each(['projection', 'dispatcher', 'computer', 'gateway'])(
  '%s cannot request bootstrap metadata reports', refusesMetadataMonitoring);

async function refusesOtherSystemRequests() {
  await refused(fixture.connection, '$SYS.REQ.SERVER.PING.JSZ');
  await refused(fixture.connection, '$SYS.REQ.SERVER.PING.VARZ');
  await refused(fixture.connection, '$SYS.REQ.SERVER.PING.STATSZ');
}
it('the command key cannot send other system requests', refusesOtherSystemRequests);

const budgetUser = 'budget';
const administrator = 'administrator';
const budgetSilo = 'test-silo';
const budgetStream = 'budget-test-silo';
const subscription = 'subscription';
const brokerInfoSubject = '$JS.API.INFO';
const brokerRequestTimeoutMs = 1_000;

/** Verify actual broker refusals alongside a working conditional append to this silo alone. */
async function isolatedBudget()
{
  const settings = { budgetSilo };
  const server = await natsFixture(settings);
  onTestFinished(server.close);
  const client = await server.client(budgetUser);
  const writer = await createEventStore(client);
  const own = server.env(budgetUser);
  const command = server.env();
  const certificate = new X509Certificate(await readFile(own.NATS_CERT_FILE));
  assert.equal(certificate.subject, 'CN=budget');
  assert.equal(own.NATS_INBOX_PREFIX, '_INBOX.budget');
  const seed = await readFile(own.NATS_NKEY_SEED_FILE);
  const existing = await readFile(command.NATS_NKEY_SEED_FILE);
  assert.equal(seed.equals(existing), false);

  const fields = { periodStart: '2026-12-01T00:00:00.000Z' };
  const period = envelope(budgetSilo, budgetStream, 'budget.period_started', fields);
  const append = { event: period, expectedSequence: 0 };
  const saved = await writer.append(append);
  assert.equal(saved.status, 'appended');
  const sequence = await writer.head(budgetStream);
  assert.equal(sequence, saved.sequence);
  const stored = await writer.readEvent(sequence);
  assert.equal(stored.event.id, period.id);

  for (const subject of [
    'ev.budget.someone-else', 'ev.member.alice', 'ev.conversation.test-silo',
    '$JS.API.STREAM.CREATE.EVENTS', '$JS.API.STREAM.DELETE.EVENTS',
    '$JS.API.STREAM.PURGE.EVENTS', '$JS.API.CONSUMER.CREATE.EVENTS',
    '$JS.API.STREAM.MSG.GET.OTHER', 'bootstrap.meta',
  ])
    await refused(client, subject);
  for (const subject of ['_INBOX.command.stolen', 'ev.>', 'ev.budget.test-silo'])
    await refused(client, subject, subscription);
  for (const subject of ['ev.budget.test-silo', 'ev.budget.someone-else'])
    await refused(server.connection, subject);
  for (const subject of [
    '_INBOX.budget.response', '_INBOX.budget.*', '_INBOX.*.response', '_INBOX.*.>', '>',
  ])
    await refused(server.connection, subject, subscription);

  const operator = await server.client(administrator);
  await privateReplies(server.connection, client, operator);
  const projection = await server.client('projection');
  const replay = await createEventStore(projection);
  const projected = await replay.readEvent(sequence);
  assert.equal(projected.event.id, period.id);
  const confirmed = await server.store.readEvent(sequence);
  assert.equal(confirmed.event.id, period.id);
  assert.equal(await writer.head(), sequence);
}

it('allows one silo budget subject and no stream or consumer administration', isolatedBudget);

const streamManagement = [
  '$JS.API.STREAM.CREATE.EVENTS', '$JS.API.STREAM.RESTORE.EVENTS',
  '$JS.SNAPSHOT.RESTORE.EVENTS.session',
];

/** Check the broker itself refuses management requests, even with a valid application identity. */
async function isolatedAdministration()
{
  const settings = { budgetSilo };
  const server = await natsFixture(settings);
  onTestFinished(server.close);
  const writer = await server.client(budgetUser);
  const admin = await server.client(administrator);
  const command = server.connection;
  const member = { ...event('ordinary-command'), silo: budgetSilo };
  const append = { event: member, expectedSequence: 0 };
  const receipt = await server.store.append(append);
  assert.equal(receipt.status, 'appended');
  const own = server.env(administrator);
  const certificate = new X509Certificate(await readFile(own.NATS_CERT_FILE));
  assert.equal(certificate.subject, 'CN=administrator');
  assert.equal(own.NATS_INBOX_PREFIX, '_INBOX.administrator');
  const adminSeed = await readFile(own.NATS_NKEY_SEED_FILE);
  for (const identity of ['budget', 'command'])
  {
    const location = server.env(identity);
    const seed = await readFile(location.NATS_NKEY_SEED_FILE);
    assert.equal(seed.equals(adminSeed), false);
  }

  for (const role of [writer, command])
  {
    for (const subject of streamManagement)
      await refused(role, subject);
    await refused(role, '_INBOX.administrator.reply', subscription);
  }
  for (const role of [writer, command, admin])
  {
    for (const subject of [
      '$JS.API.STREAM.DELETE.EVENTS', '$JS.API.STREAM.PURGE.EVENTS',
      '$JS.API.STREAM.UPDATE.EVENTS', '$JS.API.STREAM.RESTORE.OTHER',
      '$JS.API.CONSUMER.CREATE.EVENTS',
    ])
      await refused(role, subject);
  }
  for (const subject of [
    'ev.budget.test-silo', 'ev.member.alice', '$JS.API.STREAM.SNAPSHOT.EVENTS',
    '$JS.API.STREAM.CREATE.OTHER', '$JS.SNAPSHOT.RESTORE.OTHER.session',
  ])
    await refused(admin, subject);
  for (const subject of ['_INBOX.command.reply', '_INBOX.budget.reply', '_INBOX.>'])
    await refused(admin, subject, subscription);
  const after = await server.store.readEvent(receipt.sequence);
  assert.equal(after.event.id, member.id);
  assert.equal(await server.store.head(), receipt.sequence);
}

it('keeps offline restore and provisioning out of both event writers', isolatedAdministration);

/** Reject wildcard, multi-token and malformed silo identifiers before generating a user. */
function rejectBudgetScope()
{
  const invalid = ['', '*', '>', 'one.two', 'one.>', 'silo,other', 'whitespace '];
  for (const silo of invalid) {
    const prepare = budgetRole.bind(null, silo);
    assert.throws(prepare);
  }
}

it('refuses malformed or broad Budget subjects before creating the test role', rejectBudgetScope);

/** Require one known command user and independent public NATS user keys. */
async function validateBudgetProfile()
{
  const config = await readFile('infra/nats/nats.conf', 'utf8');
  const prepare = budgetWriterRole(budgetSilo);
  const user = nkeys.createUser();
  const account = nkeys.createAccount();
  const operator = nkeys.createUser();
  try
  {
    const valid = user.getPublicKey();
    const unrelated = account.getPublicKey();
    const admin = operator.getPublicKey();
    const combined = prepare(config, valid, admin);
    const duplicate = prepare.bind(null, combined, valid, admin);
    const missing = prepare.bind(null, '', valid, admin);
    const repeated = prepare.bind(null, config + config, valid, admin);
    const wrongRole = prepare.bind(null, config, unrelated, admin);
    const invalidKey = prepare.bind(null, config, valid + '.>', admin);
    const wrongAdmin = prepare.bind(null, config, valid, unrelated);
    const shared = prepare.bind(null, config, valid, valid);
    assert.throws(wrongAdmin);
    assert.throws(shared);
    assert.throws(duplicate);
    assert.throws(missing);
    assert.throws(repeated);
    assert.throws(wrongRole);
    assert.throws(invalidKey);
  }
  finally
  {
    user.clear();
    account.clear();
    operator.clear();
  }
}

it('refuses an ambiguous command configuration or a non-user key', validateBudgetProfile);

/** Check delivery, since NATS can accept a broad subscription and filter individual messages. */
async function privateReplies(
  command: NatsConnection, writer: NatsConnection, operator: NatsConnection,
)
{
  const subscriber = command.subscribe('_INBOX.>');
  const timeout = brokerRequestTimeoutMs;
  const privateReply = { timeout, noMux: true, reply: '_INBOX.budget.response' };
  const adminReply = { timeout, noMux: true, reply: '_INBOX.administrator.response' };
  const controlReply = { timeout, noMux: true, reply: '_INBOX.command.control' };
  try
  {
    await command.flush();
    const own = await writer.request(brokerInfoSubject, '', privateReply);
    assert.equal(own.subject, privateReply.reply);
    const admin = await operator.request(brokerInfoSubject, '', adminReply);
    assert.equal(admin.subject, adminReply.reply);
    const ordinary = await command.request(brokerInfoSubject, '', controlReply);
    assert.equal(ordinary.subject, controlReply.reply);
    await command.flush();
    assert.equal(subscriber.getReceived(), 1);
    for await (const message of subscriber)
    {
      assert.equal(message.subject, controlReply.reply);
      break;
    }
  }
  finally
  {
    subscriber.unsubscribe();
  }
}
