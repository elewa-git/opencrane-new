/** @file Exercise settlement with a real leased writer and a dedicated dispatcher identity. */

import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { createServer, request } from 'node:https';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setImmediate as nextTurn } from 'node:timers/promises';

import { afterEach, it, onTestFinished, vi } from 'vitest';

import { databases } from '@opencrane/authz-fixture';
import type { BudgetCommandCredentials } from '@opencrane/budgets-commands/transport.types';
import { privateSettlementHandler } from '@opencrane/budgets-writer/settlement-handler';
import { envelope } from '@opencrane/event-store/model-event';
import { natsFixture } from '@opencrane/nats-broker-fixture';
import type { BudgetActor } from '@opencrane/models/budget-actor';
import type { Db } from '@opencrane/projections/db';
import { pgDb } from '@opencrane/projections-database/postgres';

import {
  ensureBudgetCommandCredentials, ensureSettlementCredentials,
} from '../../../../infra/dev-stack/key-check-certificates.ts';
import { localService } from '../../../../infra/dev-stack/test/service-name.ts';
import { runBudget } from '../../src/main.ts';
import { startPrivateSettlement } from '../../src/settlement.ts';

const silo = 'test';
const host = '127.0.0.1';
const testTimeoutMs = 90_000;
const namespace = 'test-silo';
const missingService = 'other-silo';
const payment = '/settle';
const computer = 'computer-assistant';

/** Remove the test DNS resolver before another case starts. */
function restore()
{
  vi.restoreAllMocks();
}

afterEach(restore);

/** Keep the two issuing authorities and every test service private to this test. */
async function identities(service?: string)
{
  const root = join(tmpdir(), 'settlement-test-');
  const directory = await mkdtemp(root);

  /** Remove the test keys even if a handshake fails. */
  function removeKeys()
  {
    const settings = { force: true, recursive: true };
    return rm(directory, settings);
  }

  onTestFinished(removeKeys);
  const roles = await ensureSettlementCredentials(directory, service);
  const command = await ensureBudgetCommandCredentials(directory, service);
  return { roles, command };
}

/** Give the Budget actor its existing local event permissions and an isolated writer lease. */
async function installation(service?: string)
{
  const { roles, command } = await identities(service);
  const log = await natsFixture();
  onTestFinished(log.close);
  const storage = await databases();
  const release = storage.close.bind(storage);
  onTestFinished(release);
  const database = pgDb(storage.queue);
  return { roles, command, log, database };
}

/** Store the actual provider observation. Only the reference may come from the caller. */
async function savedUsage(actor: BudgetActor)
{
  const call = {
    model: 'gpt-6-luna', priceTableId: 'openai-2026-10-02-all-eur95',
    computerId: 'computer', assistantId: 'assistant', requesterId: 'alice',
    conversationId: 'conversation', turnId: 'turn', threadId: 'thread',
    payingGroupId: 'installation-default', contextDigest: '0'.repeat(64),
  };
  const permitId = await actor.beginCall(call);
  const usage = { inputTokens: 100_000, outputTokens: 2000 };
  await actor.effect(permitId, usage);
  const subject = 'effect-' + permitId;
  const position = await actor.store.head(subject);
  const stored = await actor.store.readEvent(position);
  const { event } = stored;
  assert.equal(event.type, 'effect.observed');
  const data = event.data;
  assert(data && typeof data === 'object' && 'costCents' in data);
  const cents = data['costCents'];
  assert(typeof cents === 'number' && cents > 0);
  const changed = { ...data, costCents: 0 };
  const altered = envelope(silo, subject, event.type, changed, event.id);
  return { altered, cents, event, permitId };
}

/** Name a foreign installation first. A failed handshake cannot fall back to loopback. */
async function appliesOnlySavedUsage()
{
  const { roles, log, database } = await installation(namespace);

  /** Exercise the real handler while the same database connection owns the writer. */
  async function serve(locked: Db, actor: BudgetActor)
  {
    const { event, altered, cents } = await savedUsage(actor);
    const revision = actor.state.sequence;
    const listener = await startPrivateSettlement(actor, locked, 0, roles.writer, namespace);
    try
    {
      const names = localService();
      const wrong = privateSettlementHandler(listener.port, roles.dispatcher, missingService);
      await assert.rejects(wrong.handle(event, database));
      assert.equal(actor.state.sequence, revision);
      const handler = privateSettlementHandler(listener.port, roles.dispatcher, namespace);
      await handler.handle(altered, database);
      const reservation = actor.state.reservations[0];
      assert.equal(reservation?.settledCents, cents);
      const settled = actor.state.sequence;
      assert(settled > revision);
      await handler.handle(event, database);
      assert.equal(actor.state.sequence, settled);
      assert.deepEqual(names, [
        'budget.other-silo.svc', 'budget.test-silo.svc', 'budget.test-silo.svc',
      ]);
    }
    finally
    {
      await listener.close();
    }
  }

  await runBudget(database, log.store, silo, serve);
}

it('settles from saved usage once despite a changed report and replay', appliesOnlySavedUsage,
  testTimeoutMs);

/** Exercise direct callers without trusting the dispatcher to filter extra fields. */
async function send(port: number, identity: BudgetCommandCredentials, body: string)
{
  const options = { ...identity, host, port, method: 'POST', path: payment, agent: false as const };
  const response = Promise.withResolvers<IncomingMessage>();
  const operation = request(options, response.resolve);
  operation.once('error', response.reject);
  operation.end(body);
  const reply = await response.promise;
  reply.resume();
  return reply.statusCode;
}

/** Preserve audit refusals and reject changes when the original database lease is unavailable. */
async function refusesUntrustedSettlement()
{
  const { roles, command, log, database } = await installation();

  /** The spending credentials cannot start or call a settlement listener. */
  async function serve(locked: Db, actor: BudgetActor)
  {
    const { event, permitId } = await savedUsage(actor);
    const revision = actor.state.sequence;
    await assert.rejects(startPrivateSettlement(actor, locked, 0, command.writer));
    const listener = await startPrivateSettlement(actor, locked, 0, roles.writer);
    try
    {
      const { port } = listener;
      const wrong = privateSettlementHandler.bind(null, port, command.gateway);
      assert.throws(wrong);
      const credentials = { ...command.gateway, ca: roles.writer.ca };
      const reference = { eventId: event.id, permitId };
      await assert.rejects(send(port, credentials, JSON.stringify(reference)));
      const extra = { ...reference, costCents: 0 };
      const refusal = await send(port, roles.dispatcher, JSON.stringify(extra));
      assert.equal(refusal, 403);
      const probe = vi.spyOn(locked, 'query');
      probe.mockRejectedValueOnce(new Error('Lease unavailable'));
      const handler = privateSettlementHandler(port, roles.dispatcher);
      await assert.rejects(handler.handle(event, database));
      probe.mockRestore();
      assert.equal(actor.state.sequence, revision);
      assert.equal(actor.state.reservations[0]?.settledCents, undefined);
    }
    finally
    {
      await listener.close();
    }
  }

  await runBudget(database, log.store, silo, serve);
}

it('refuses a spending role, extra fields and a lost lease', refusesUntrustedSettlement,
  testTimeoutMs);

/** Wait for a lost Computer reference to finish while the writer still owns the lease. */
async function drainsLoss()
{
  const { roles, log, database } = await installation();

  /** Pause just after checking the saved identifiers and before applying the loss. */
  async function serve(locked: Db, actor: BudgetActor)
  {
    const fields = { assistantId: 'assistant', computerId: 'computer' };
    const loss = envelope(silo, computer, 'computer.lost', fields);
    await log.seed([loss]);
    const pending = Promise.withResolvers<void>();
    const release = Promise.withResolvers<void>();

    /** Keep the real writer behind the test pause. */
    async function recordLoss(subject: string, id: string)
    {
      assert.equal(subject, computer);
      assert.equal(id, loss.id);
      pending.resolve();
      await release.promise;
      return actor.computerLostRecorded(subject, id);
    }

    const settleRecorded = actor.settleRecorded.bind(actor);
    const writer = { store: log.store, silo, computerLostRecorded: recordLoss, settleRecorded };
    const listener = await startPrivateSettlement(writer, locked, 0, roles.writer);
    const handler = privateSettlementHandler(listener.port, roles.dispatcher);
    const payment = handler.handle(loss, database);
    let closed = false;

    /** Record listener shutdown only once the lease can safely be released. */
    function finished()
    {
      closed = true;
    }

    try
    {
      await Promise.race([pending.promise, payment]);
      const draining = listener.close();
      const shutdown = draining.then(finished);
      await nextTurn();
      assert.equal(closed, false);
      release.resolve();
      await Promise.all([payment, shutdown]);
      assert.equal(closed, true);
    }
    finally
    {
      release.resolve();
      await listener.close();
    }
  }

  await runBudget(database, log.store, silo, serve);
}

it('finishes a loss before closing the encrypted settlement listener', drainsLoss, testTimeoutMs);

/** Require a complete acknowledgement. Never follow a redirect or retry a lost receipt. */
async function requiresReceipt()
{
  const { roles } = await identities();
  const options = { ...roles.writer, requestCert: true, rejectUnauthorized: true };
  let received = 0;
  const refusal = Buffer.from('{"error":"not accepted"}');
  const invalid = Buffer.from([0x7b, 0x7d, 0xff]);
  const replies = [refusal, invalid, Buffer.from('{} '), Buffer.from('{}{}')];

  /** Change one reply at a time to reveal an automatic retry or an unchecked body. */
  function respond(incoming: IncomingMessage, response: ServerResponse)
  {
    incoming.resume();
    const index = received++;
    if (index < replies.length)
    {
      response.end(replies[index]);
      return;
    }
    if (index === replies.length)
    {
      response.writeHead(307, { location: '/settle' });
      response.end('{}');
      return;
    }
    response.destroy();
  }

  const server = createServer(options, respond);
  server.listen(0, host);
  await once(server, 'listening');
  try
  {
    const address = server.address();
    assert(address && typeof address !== 'string');
    const handler = privateSettlementHandler(address.port, roles.dispatcher);
    const saved = { assistantId: 'assistant', computerId: 'computer' };
    const loss = envelope(silo, computer, 'computer.lost', saved);

    /** A queue receipt is the dispatcher's responsibility after a successful response. */
    function refuseQuery(): never
    {
      throw new Error('Unexpected query');
    }

    const database = { query: refuseQuery };
    for (let attempt = 1; attempt <= replies.length + 2; attempt++)
    {
      await assert.rejects(handler.handle(loss, database));
      assert.equal(received, attempt);
    }
  }
  finally
  {
    await server[Symbol.asyncDispose]();
  }
}

it('rejects an altered, redirected or missing receipt without retrying', requiresReceipt);
