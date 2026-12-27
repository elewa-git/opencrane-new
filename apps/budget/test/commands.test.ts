/** @file Exercise the signed Gateway command path with one leased Budget writer. */

import assert from 'node:assert/strict';
import { X509Certificate } from 'node:crypto';
import { request as httpRequest, type IncomingMessage } from 'node:http';
import { request } from 'node:https';

import { it, onTestFinished, vi } from 'vitest';

import { createStore } from '@opencrane/authz/client';
import { memberAuthorisation } from '@opencrane/authz/members';
import { databases, openfga, until } from '@opencrane/authz-fixture';
import { budgetReply } from '@opencrane/budgets-commands';
import type { BudgetCommandCredentials } from '@opencrane/budgets-commands/transport.types';
import { createEventStore } from '@opencrane/event-store/jetstream';
import { envelope } from '@opencrane/event-store/model-event';
import { natsFixture, tcpProxy } from '@opencrane/nats-broker-fixture';
import { sha256Hex } from '@opencrane/events-digest';
import type { BudgetActor } from '@opencrane/models/budget-actor';
import type { Db } from '@opencrane/projections/db';
import { pgDb } from '@opencrane/projections-database/postgres';

import { budgetIdentities, commandGateway, installedGateway, processGateway } from '../../../infra/dev-stack/test/budget-command.ts';
import { localService } from '../../../infra/dev-stack/test/service-name.ts';
import { startBudgetCommands } from '../src/commands.ts';
import { runBudget } from '../src/main.ts';
import { commandProcess } from './writer-process.ts';

const host = '127.0.0.1';
const silo = 'budget-test';
const admin = 'alice';
const administrator = 'admin';
const post = 'POST';
const budgetPath = '/budgets';
const globalLimit = 'global';
const unavailable = 503;
const limitSet = 'budget.ceiling_set';
const testTimeoutMs = 90_000;

type Keys = Awaited<ReturnType<typeof budgetIdentities>>;

/** Sign an independent command example and retain the exact submitted bytes. */
async function change(keys: Keys, commandId: string, expectedSequence: number, ceilingCents: number)
{
  const command = { commandId, expectedSequence, scope: globalLimit, ceilingCents } as const;
  const body = JSON.stringify(command);
  const claims = { silo, memberId: admin, commandDigest: sha256Hex(body) };
  const token = await keys.tokens.budget(claims);
  const headers = { authorization: 'Bearer ' + token.value, 'content-type': 'application/json' };
  const options = { method: post, headers, body };
  return { command, options };
}

/** Check that a completed change can be confirmed after the original reply was lost. */
async function receipt(response: Response, signed: Awaited<ReturnType<typeof change>>)
{
  assert.equal(response.status, 200);
  const result = await budgetReply(response, signed.command, admin);
  assert('receipt' in result);
  return result.receipt;
}

/** A second caller on the same revision can recover a receipt but cannot spend the revision twice. */
async function concurrentChange(url: string, actor: BudgetActor, keys: Keys)
{
  const revision = actor.state.sequence;
  const signed = await change(keys, 'same-change', revision, 6500);
  const first = fetch(url, signed.options);
  const second = fetch(url, signed.options);
  const [original, replayed] = await Promise.all([first, second]);
  const saved = await receipt(original, signed);
  assert.deepEqual(await receipt(replayed, signed), saved);
  assert.equal(actor.state.ceilingCents, 6500);
  const next = actor.state.sequence;
  assert.equal(next, saved.sequence);
  const stale = await change(keys, 'another-change', revision, 7000);
  const conflict = await fetch(url, stale.options);
  assert.equal(conflict.status, 409);
  assert.equal(actor.state.sequence, next);
}

/** Reject changed signatures and invalid or oversized bytes without recording any spending. */
async function rejectInvalid(url: string, actor: BudgetActor, keys: Keys, locked: Db)
{
  const revision = actor.state.sequence;
  const signed = await change(keys, 'invalid-change', revision, 7000);
  const { commandId, scope, expectedSequence, ceilingCents } = signed.command;
  const unsigned = { method: post, body: signed.options.body };
  const missing = await fetch(url, unsigned);
  assert.equal(missing.status, 403);
  const reordered = { scope, commandId, expectedSequence, ceilingCents };
  const changed = { ...signed.options, body: JSON.stringify(reordered) };
  const invalid = await fetch(url, changed);
  assert.equal(invalid.status, 403);
  const duplicate = '{"scope":"global","scope":"global"}';
  const overLimit = signed.options.body.padEnd(1_048_577, ' ');
  const bytes = Buffer.from(signed.options.body);
  const marker = Buffer.from([0xef, 0xbb, 0xbf]);
  const marked = Buffer.concat([marker, bytes]);
  const invalidText = Buffer.from([34, 0xff, 34]);
  const extra = Buffer.concat([bytes, Buffer.from([0])]);
  const malformed = [duplicate, overLimit, marked, invalidText, extra];
  const lease = vi.spyOn(locked, 'query');
  try {
    for (const body of malformed) {
      const request = { ...signed.options, body };
      const response = await fetch(url, request);
      assert.equal(response.status, unavailable);
    }
    assert.equal(lease.mock.calls.length, 0);
  } finally {
    lease.mockRestore();
  }
  assert.equal(actor.state.sequence, revision);
}

/** Break the authenticated connection after the append and before any receipt reaches Gateway. */
async function loseReply(url: string, actor: BudgetActor, keys: Keys, disconnect: () => void)
{
  const original = actor.store.append.bind(actor.store);
  const signed = await change(keys, 'lost-change', actor.state.sequence, 8000);
  let writes = 0;

  /** Send the real change once and sever the proxy as soon as the log confirms it. */
  async function dropAfterSave(command: Parameters<typeof original>[0])
  {
    const result = await original(command);
    writes++;
    disconnect();
    return result;
  }

  const appends = vi.spyOn(actor.store, 'append');
  appends.mockImplementation(dropAfterSave);
  try {
    const uncertain = await fetch(url, signed.options);
    assert.equal(uncertain.status, unavailable);
    const text = await uncertain.text();
    assert.equal(text, '{"status":"refused"}');
    assert.equal(writes, 1);
    const retry = await fetch(url, signed.options);
    const recovered = await receipt(retry, signed);
    assert.equal(recovered.commandId, 'lost-change');
    const stored = await actor.store.readEvent(recovered.sequence);
    assert.equal(stored.event.type, limitSet);
    assert.equal(actor.state.ceilingCents, 8000);
    assert.equal(writes, 1);
  } finally {
    appends.mockRestore();
  }
}

/** Never apply a signed change once the lease session stops answering. */
async function loseSession(locked: Db, url: string, actor: BudgetActor, keys: Keys)
{
  const revision = actor.state.sequence;
  const signed = await change(keys, 'lost-lease', revision, 8100);
  const database = vi.spyOn(locked, 'query');
  const failure = new Error('Lease unavailable');
  database.mockRejectedValueOnce(failure);
  try {
    const refused = await fetch(url, signed.options);
    assert.equal(refused.status, unavailable);
    assert.equal(actor.state.sequence, revision);
  } finally {
    database.mockRestore();
  }
}

/** Exercise the real lease, event stream and current membership on a fresh installation. */
async function installation(separateWriter = false, namespace?: string)
{
  const keys = await budgetIdentities(namespace);
  const options = separateWriter ? { budgetSilo: silo } : {};
  const log = await natsFixture(options);
  onTestFinished(log.close);
  const permissions = await openfga();
  const stopPermissions = permissions.close.bind(permissions);
  onTestFinished(stopPermissions);
  const databasesInUse = await databases();
  const stopDatabases = databasesInUse.close.bind(databasesInUse);
  onTestFinished(stopDatabases);
  const database = pgDb(databasesInUse.queue);
  const binding = await createStore(permissions.apiUrl, silo);
  const member = { memberId: admin, role: administrator, displayName: 'Alice', email: 'alice@example.test' };
  const joined = envelope(silo, 'member-alice', 'member.joined', member);
  await log.seed([joined]);
  const access = memberAuthorisation(binding);
  await access.handler.handle(joined, database);
  return { keys, log, binding, database, queue: databasesInUse.queue };
}

/** Drive Gateway against the leased actor and interrupt an accepted command before its reply. */
async function leasedChanges()
{
  const { keys, log, binding, database } = await installation();

  /** Keep both sockets and the controllable test proxy inside the same lease. */
  async function serve(locked: Db, actor: BudgetActor)
  {
    const settings = { actor, identity: keys.identity, binding, locked };
    const listener = await startBudgetCommands(settings, 0, keys.roles.writer);

    /** Connect the test proxy to this writer and no other listener. */
    function destination()
    {
      return { host, port: listener.port };
    }

    const proxy = await tcpProxy(destination);
    try {
      const gateway = await commandGateway(actor, binding, keys.identity, proxy.port, keys.roles.gateway);
      const url = gateway.url + budgetPath;
      try {
        await concurrentChange(url, actor, keys);
        await rejectInvalid(url, actor, keys, locked);
        await loseReply(url, actor, keys, proxy.dropConnections);
        await checkRoles(listener.port, keys);
        await loseSession(locked, url, actor, keys);
        await listener.close();
        const signed = await change(keys, 'stopped', actor.state.sequence, 9000);
        const stopped = await fetch(url, signed.options);
        assert.equal(stopped.status, unavailable);
        assert.equal(actor.state.ceilingCents, 8000);
      } finally {
        await gateway.close();
      }
    } finally {
      await listener.close();
      await proxy.close();
    }
  }

  await runBudget(database, log.store, silo, serve);
}

/** Keep unrelated command and settlement paths off the Budget administration socket. */
async function directRequest(port: number, tls: BudgetCommandCredentials, path: string)
{
  const options = { host, port, ...tls, path, method: post, agent: false as const };
  const result = Promise.withResolvers<number>();
  const outgoing = request(options);
  outgoing.once('error', result.reject);
  /** Finish the direct routing probe once the response status arrives. */
  function receive(response: IncomingMessage)
  {
    response.resume();
    result.resolve(response.statusCode ?? 0);
  }
  outgoing.once('response', receive);
  outgoing.end('{}');
  return result.promise;
}

/** Keep the authority and both leaf roles distinct from every previous private service. */
async function checkRoles(port: number, keys: Keys)
{
  const { gateway, writer } = keys.roles;
  const issuer = new X509Certificate(gateway.ca);
  const sender = new X509Certificate(gateway.cert);
  const receiver = new X509Certificate(writer.cert);
  assert.equal(issuer.subject, 'CN=opencrane-budget-command');
  assert.equal(sender.subject, 'CN=opencrane-budget-gateway');
  assert.equal(receiver.subject, 'CN=opencrane-budget-writer');
  for (const path of ['/settle', '/computer-lost', '/personal-plan', '/providers/verify'])
    assert.equal(await directRequest(port, gateway, path), 404);
  const { foreign, approval } = await keys.others();
  for (const client of [foreign.gateway, approval.gateway, writer]) {
    const wrong = { ...client, ca: gateway.ca };
    await assert.rejects(directRequest(port, wrong, budgetPath));
  }
}

it('changes a ceiling through one leased writer and refuses a lost receipt without retry',
  leasedChanges, testTimeoutMs);

/** Keep a standby out until the old leader has released or lost its real database lease. */
async function transferLease()
{
  const { keys, log, binding, queue } = await installation(true);
  const address = queue.options.connectionString;
  assert(address);
  const settings = {
    ...keys.settings,
    ...log.env('budget'),
    SILO_ID: silo,
    OPENFGA_API_URL: binding.apiUrl,
    OPENFGA_STORE_ID: binding.storeId,
    OPENFGA_MODEL_ID: binding.authorizationModelId,
  };
  const stream = 'budget-' + silo;
  const wrong = { ...settings, BUDGET_COMMAND_CERT_FILE: settings.BUDGET_COMMAND_CA_FILE };
  const misplaced = await commandProcess(wrong, address);
  await misplaced.failed(false);
  assert.equal(await log.store.head(stream), 0);
  const first = await commandProcess(settings, address);
  await until(first.listening);
  const gateway = await processGateway(first.port, keys.roles.gateway);
  onTestFinished(gateway.close);
  const signed = await change(keys, 'first-process', await log.store.head(stream), 2300);
  const original = await receipt(await fetch(gateway.url + budgetPath, signed.options), signed);

  /** Wait for actual contention on this test database without relying on a sleep. */
  async function waiting()
  {
    const query = 'SELECT EXISTS (SELECT FROM pg_locks WHERE locktype = $1 AND NOT granted ' +
      'AND database = (SELECT oid FROM pg_database WHERE datname = current_database())) AS waiting';
    const result = await queue.query<{ waiting: boolean }>(query, ['advisory']);
    return result.rows[0]?.waiting === true;
  }

  const interrupted = await commandProcess(settings, address);
  await until(waiting);
  assert.equal(interrupted.listening(), false);
  await interrupted.stop();
  assert.equal(await log.store.head(stream), original.sequence);

  const next = await commandProcess(settings, address);
  await until(waiting);
  assert.equal(next.listening(), false);
  assert.equal(await log.store.head(stream), original.sequence);
  first.disconnect();
  await first.failed(true);
  await until(next.listening);
  const replacement = await processGateway(next.port, keys.roles.gateway);
  onTestFinished(replacement.close);
  const replay = await fetch(replacement.url + budgetPath, signed.options);
  assert.deepEqual(await receipt(replay, signed), original);
  const stale = await fetch(gateway.url + budgetPath, signed.options);
  assert.equal(stale.status, unavailable);
  await next.stop();
}

it('keeps standbys closed, stops on lease loss and recovers a signed receipt in a new process',
  transferLease, testTimeoutMs);

/** A DNS answer pointing to another silo must fail before that writer receives a spending change. */
async function namedWriter()
{
  const namespace = 'budget-test';
  const { keys, log, binding, database } = await installation(true, namespace);
  const user = await log.client('budget');
  const writer = await createEventStore(user);

  /** Use the dedicated NATS role and an actual lease for every request to the named Service. */
  async function serve(locked: Db, actor: BudgetActor)
  {
    const settings = { actor, binding, locked, identity: keys.identity };
    const listener = await startBudgetCommands(settings, 0, keys.roles.writer, namespace);
    try
    {
      const version = actor.state.sequence;
      const signed = await change(keys, 'named-service', version, 4500);
      const invalid = processGateway.bind(null, listener.port, keys.roles.gateway, 'budget.other.svc');
      assert.throws(invalid);
      const wrong = await processGateway(listener.port, keys.roles.gateway, 'other-install');
      try
      {
        const queries = localService();
        const denied = await fetch(wrong.url + budgetPath, signed.options);
        assert.equal(denied.status, unavailable);
        await denied.body?.cancel();
        assert.equal(actor.state.sequence, version);
        assert.deepEqual(queries, ['budget.other-install.svc']);
      }
      finally
      {
        vi.restoreAllMocks();
        await wrong.close();
      }

      const correct = await processGateway(listener.port, keys.roles.gateway, namespace);
      try
      {
        const queries = localService();
        const result = await fetch(correct.url + budgetPath, signed.options);
        const saved = await receipt(result, signed);
        assert.equal(actor.state.sequence, saved.sequence);
        assert.equal(actor.state.ceilingCents, 4500);
        assert.deepEqual(queries, ['budget.budget-test.svc']);
      }
      finally
      {
        vi.restoreAllMocks();
        await correct.close();
      }
    }
    finally
    {
      await listener.close();
    }
  }

  await runBudget(database, writer, silo, serve);
}

it('delivers a signed change only to the Budget Service in the expected namespace',
  namedWriter, testTimeoutMs);

const installed = 'installed';
const privateWriter = 'private';
const delivery = 'delivery';
const queue = 'queue';
const replay = 'replay';
const delayedChecks = [
  { route: installed, step: delivery },
  { route: privateWriter, step: delivery },
  { route: installed, step: queue },
  { route: privateWriter, step: queue },
  { route: installed, step: replay },
  { route: privateWriter, step: replay },
];

/** Wait for the server to accept the headers before releasing a complete signed request. */
function upload(
  port: number, signed: Awaited<ReturnType<typeof change>>, tls?: BudgetCommandCredentials,
)
{
  const { headers, body } = signed.options;
  const delayed = { ...headers, expect: '100-continue', 'content-length': Buffer.byteLength(body) };
  const options = { host, port, path: budgetPath, method: post, headers: delayed, agent: false as const };
  const secure = { ...options, ...tls };
  const outgoing = tls ? request(secure) : httpRequest(options);
  const result = Promise.withResolvers<number>();

  function finish()
  {
    outgoing.end(body);
  }

  function receive(response: IncomingMessage)
  {
    response.resume();
    result.resolve(response.statusCode ?? 0);
  }

  outgoing.once('continue', finish);
  outgoing.once('response', receive);
  outgoing.once('error', result.reject);
  outgoing.flushHeaders();
  return result.promise;
}

/** Interrupt the session after the first private check or while the append is queued. */
async function interruptedCommand(example: typeof delayedChecks[number])
{
  const { keys, log, binding, database } = await installation();

  async function serve(locked: Db, actor: BudgetActor)
  {
    const settings = { actor, identity: keys.identity, binding, locked };
    const direct = example.route === installed;
    const listener = direct
      ? await installedGateway(actor, binding, keys.identity, locked)
      : await startBudgetCommands(settings, 0, keys.roles.writer);
    const credentials = direct ? undefined : keys.roles.gateway;
    try
    {
      const signed = await change(keys, 'lease-command', actor.state.sequence, 6200);
      const send = upload.bind(undefined, listener.port, signed, credentials);
      if (example.step === replay)
        assert.equal(await send(), 200);
      const revision = actor.state.sequence;
      const ceiling = actor.state.ceilingCents;
      const query = locked.query.bind(locked);
      const probe = vi.spyOn(locked, 'query');
      const save = actor.store.append.bind(actor.store);
      const append = vi.spyOn(actor.store, 'append');
      const failure = new Error('Lease no longer available');

      /** Fail the recheck at the event store after earlier checks have succeeded. */
      function failAtAppend(command: Parameters<typeof save>[0])
      {
        probe.mockRejectedValueOnce(failure);
        return save(command);
      }

      try
      {
        if (example.step === queue)
          append.mockImplementationOnce(failAtAppend);
        else
        {
          if (!direct)
            probe.mockImplementationOnce(query);
          probe.mockRejectedValueOnce(failure);
        }
        assert.equal(await send(), unavailable);
        assert.equal(actor.state.sequence, revision);
        assert.equal(actor.state.ceilingCents, ceiling);
        const expected = example.step === queue ? 1 : 0;
        assert.equal(append.mock.calls.length, expected);
      }
      finally
      {
        append.mockRestore();
        probe.mockRestore();
      }
      assert.equal(await send(), 200);
      const saved = actor.state.sequence;
      assert.equal(actor.state.ceilingCents, 6200);
      assert.equal(await send(), 200);
      assert.equal(actor.state.sequence, saved);
    }
    finally
    {
      await listener.close();
    }
  }

  await runBudget(database, log.store, silo, serve);
}

it.each(delayedChecks)(
  'rechecks the original lease for $route changes during $step',
  interruptedCommand, testTimeoutMs,
);
