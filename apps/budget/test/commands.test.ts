/** @file Exercise the signed Gateway command path with one leased Budget writer. */

import assert from 'node:assert/strict';
import { X509Certificate } from 'node:crypto';
import type { IncomingMessage } from 'node:http';
import { request } from 'node:https';

import { it, onTestFinished, vi } from 'vitest';

import { createStore } from '@opencrane/authz/client';
import { memberAuthorisation } from '@opencrane/authz/members';
import { databases, openfga } from '@opencrane/authz/testing';
import { budgetReply } from '@opencrane/budgets-commands';
import type { BudgetCommandCredentials } from '@opencrane/budgets-commands/transport.types';
import { envelope } from '@opencrane/event-store/model-event';
import { natsFixture, tcpProxy } from '@opencrane/event-store/testing';
import { sha256Hex } from '@opencrane/events-digest';
import type { BudgetActor } from '@opencrane/models/budget-actor';
import type { Db } from '@opencrane/projections/db';
import { pgDb } from '@opencrane/projections/postgres';

import { budgetIdentities, commandGateway } from '../../../infra/dev-stack/test/budget-command.ts';
import { startBudgetCommands } from '../src/commands.ts';
import { runBudget } from '../src/main.ts';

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
async function leasedChanges()
{
  const keys = await budgetIdentities();
  const log = await natsFixture();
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
