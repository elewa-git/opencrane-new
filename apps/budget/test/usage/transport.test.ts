/** @file Drive provider reports through a private Gateway connection to a real leased writer. */

import assert from 'node:assert/strict';
import { once } from 'node:events';
import { appendFile, mkdtemp, rm, writeFile } from 'node:fs/promises';
import type { ClientRequest, IncomingMessage, ServerResponse } from 'node:http';
import { createServer, request } from 'node:https';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, it, onTestFinished, vi } from 'vitest';

import { databases } from '@opencrane/authz-fixture';
import type { BudgetCommandCredentials } from '@opencrane/budgets-commands/transport.types';
import { history } from '@opencrane/event-store/event-history';
import { natsFixture } from '@opencrane/nats-broker-fixture';
import { sha256Hex } from '@opencrane/events-digest';
import type { BudgetActor } from '@opencrane/budgets-actor';
import { ingestUsage } from '@opencrane/models-gateway-runtime';
import type { Db } from '@opencrane/projections/db';
import { pgDb } from '@opencrane/projections-database/postgres';

import {
  ensureSettlementCredentials, ensureUsageCredentials,
} from '../../../../infra/dev-stack/key-check-certificates.ts';
import { budgetIdentities } from '../../../../infra/dev-stack/test/budget-command.ts';
import { localService } from '../../../../infra/dev-stack/test/service-name.ts';
import { privateUsageReader, usageReporter } from '../../../../infra/dev-stack/test/usage.ts';
import { runBudget } from '../../src/main.ts';
import { startPrivateUsage } from '../../src/usage/listener.ts';
import { budgetPoll } from '../../src/usage/poll.ts';

const silo = 'test';
const host = '127.0.0.1';
const namespace = 'test-silo';
const other = 'other-silo';
const testTimeoutMs = 90_000;
const globalLimit = 'global';
const fixture = {
  Usage: '/usage', Settle: '/settle', LimitPath: '/budgets',
  Observed: 'effect.observed', Uncertain: 'effect.uncertain',
  Error: 'error', Missing: 'missing_usage', Unsent: 'not_dispatched',
  Alert: 'security.alert_raised', Unmatched: 'effect_without_permit', High: 'high',
  Model: 'gpt-6-luna', Prices: 'openai-2026-10-02-all-eur95',
  Computer: 'computer', Assistant: 'assistant', Requester: 'alice',
  Conversation: 'conversation', Turn: 'turn', Thread: 'thread', Payer: 'installation-default',
} as const;

/** Restore DNS resolution and the original database and actor methods. */
function restore()
{
  vi.restoreAllMocks();
}

afterEach(restore);

/** Give each test its own ephemeral identities, stream and writer session. */
async function installation(service?: string)
{
  const root = join(tmpdir(), 'usage-test-');
  const directory = await mkdtemp(root);

  /** Discard the private keys and the synthetic usage file together. */
  function clean()
  {
    const options = { recursive: true, force: true };
    return rm(directory, options);
  }

  onTestFinished(clean);
  const roles = await ensureUsageCredentials(directory, service);
  const broker = await natsFixture();
  onTestFinished(broker.close);
  const storage = await databases();
  const release = storage.close.bind(storage);
  onTestFinished(release);
  const database = pgDb(storage.queue);
  const log = { silo, store: broker.store };
  return { roles, directory, log, database };
}

/** Fix the tariff on the reservation before the reporter receives a permit. */
function reserve(writer: BudgetActor)
{
  const call = {
    model: fixture.Model, priceTableId: fixture.Prices, computerId: fixture.Computer,
    assistantId: fixture.Assistant, requesterId: fixture.Requester,
    conversationId: fixture.Conversation, turnId: fixture.Turn, threadId: fixture.Thread,
    payingGroupId: fixture.Payer, contextDigest: '0'.repeat(64),
  };
  return writer.beginCall(call);
}

/** Read a persisted result independently of the listener's acknowledgement. */
async function result(actor: BudgetActor, id: string)
{
  const position = await actor.store.head('effect-' + id);
  const stored = await actor.store.readEvent(position);
  return stored.event;
}

/** Keep the last confirmed byte on failure and start a replacement reader from the file's start. */
async function resumesGatewayFile()
{
  const { roles, directory, log, database } = await installation(namespace);

  /** Check the real Gateway client against the same writer and its original lease. */
  async function serve(locked: Db, actor: BudgetActor)
  {
    const first = { id: await reserve(actor), inputTokens: 100_000, outputTokens: 2000 };
    const second = { id: await reserve(actor), outcome: fixture.Error };
    const file = join(directory, 'usage.jsonl');
    const partial = JSON.stringify(first) + '\n' + JSON.stringify(second);
    const listener = await startPrivateUsage(actor, locked, 0, roles.writer, namespace);
    try
    {
      localService();
      const createReader = privateUsageReader.bind(
        undefined, directory, log, listener.port, roles.gateway, namespace,
      );
      const effects = vi.spyOn(actor, 'effect');
      const reader = createReader();
      assert.equal(reader.file, file);
      await reader.poll();
      await writeFile(file, partial);
      await reader.poll();
      await reader.poll();
      assert.equal(effects.mock.calls.length, 1);
      const saved = await result(actor, first.id);

      await appendFile(file, '\n');
      effects.mockRejectedValueOnce(new Error('Usage write refused'));
      await assert.rejects(reader.poll());
      assert.equal(effects.mock.calls.length, 2);
      assert.equal(effects.mock.calls[1]?.[0], second.id);
      await reader.finish();
      assert.equal(effects.mock.calls.length, 3);
      assert.equal(effects.mock.calls[2]?.[0], second.id);
      const rejected = await result(actor, second.id);

      const replacement = createReader();
      await replacement.poll();
      assert.equal(effects.mock.calls.length, 5);
      assert.equal(effects.mock.calls[3]?.[0], first.id);
      assert.equal(effects.mock.calls[4]?.[0], second.id);
      assert.deepEqual(await result(actor, first.id), saved);
      assert.deepEqual(await result(actor, second.id), rejected);
      await appendFile(file, '{');
      await replacement.poll();
      await assert.rejects(replacement.finish(), /incomplete at shutdown/u);
      assert.equal(effects.mock.calls.length, 5);
    }
    finally
    {
      await listener.close();
    }
  }

  await runBudget(database, log.store, silo, serve);
}

it('resumes the Gateway usage file after refusal and replays it on replacement',
  resumesGatewayFile, testTimeoutMs);

/** Make an actual append but end the connection before the caller can see a reply. */
async function recoversUsage()
{
  const { roles, directory, log, database } = await installation(namespace);

  /** The same actor and database session serve every report including a repeated line. */
  async function serve(locked: Db, actor: BudgetActor)
  {
    const id = await reserve(actor);
    const measured = { id, inputTokens: 100_000, outputTokens: 2000, cachedInputTokens: 2500 };
    const pending = { id: await reserve(actor), uncertainReason: fixture.Missing };
    const failed = { id: await reserve(actor), outcome: fixture.Error };
    const rows = [measured, pending, failed];
    const file = join(directory, 'usage.jsonl');
    let bytes = '';
    for (const row of rows)
      bytes += JSON.stringify(row) + '\n';
    await writeFile(file, bytes);
    const cursor = { offset: 0 };
    const listener = await startPrivateUsage(actor, locked, 0, roles.writer, namespace);
    try
    {
      localService();
      const wrong = usageReporter(log, listener.port, roles.gateway, other);
      await assert.rejects(ingestUsage(wrong, file, cursor));
      assert.equal(cursor.offset, 0);
      const gateway = usageReporter(log, listener.port, roles.gateway, namespace);
      const original = actor.effect.bind(actor);
      const effects = vi.spyOn(actor, 'effect');

      /** Drop the acknowledgement only once the original actor has saved the counts. */
      async function disconnect(...args: Parameters<BudgetActor['effect']>)
      {
        await original(...args);
        throw new Error('Usage reply lost');
      }

      effects.mockImplementationOnce(disconnect);
      await assert.rejects(ingestUsage(gateway, file, cursor));
      assert.equal(cursor.offset, 0);
      assert.equal(effects.mock.calls.length, 1);
      const first = await result(actor, id);
      assert.equal(first.type, fixture.Observed);
      const data = first.data;
      assert(data && typeof data === 'object' && 'costCents' in data);
      const cents = data['costCents'];
      assert(typeof cents === 'number' && cents > 0);
      await ingestUsage(gateway, file, cursor, true);
      assert.equal(cursor.offset, Buffer.byteLength(bytes));
      const repeated = await result(actor, id);
      assert.deepEqual(repeated, first);
      const uncertainty = await result(actor, pending.id);
      assert.equal(uncertainty.type, fixture.Uncertain);
      const failure = await result(actor, failed.id);
      assert.equal(failure.type, fixture.Observed);
      await actor.settleRecorded(id, first.id);
      const reservation = actor.state.reservations[0];
      assert.equal(reservation?.settledCents, cents);
    }
    finally
    {
      await listener.close();
    }
  }

  await runBudget(database, log.store, silo, serve);
}

it('replays a lost receipt without charging twice and continues in order', recoversUsage,
  testTimeoutMs);

/** Reach the receiver directly so a strict reporter cannot hide a permissive listener. */
async function submit(
  port: number, credentials: BudgetCommandCredentials, path: string, bytes: string | Buffer,
  authorization?: string,
)
{
  const headers = authorization ? { authorization } : {};
  const options = { ...credentials, host, port, method: 'POST', path, agent: false as const, headers };
  const incoming = Promise.withResolvers<IncomingMessage>();
  const message = request(options, incoming.resolve);
  message.once('error', incoming.reject);
  message.end(bytes);
  const response = await incoming.promise;
  response.resume();
  return response.statusCode;
}

/** Check the issuer and restrict the payload to counts, even for the correct reporter. */
async function refusesChanges()
{
  const { roles, log, directory, database } = await installation();
  const { roles: command, tokens } = await budgetIdentities();
  const commandId = 'refused-limit';
  const memberId = 'admin';
  const limit = { commandId, expectedSequence: 0, scope: globalLimit, ceilingCents: 4000 };
  const signed = JSON.stringify(limit);
  const claims = { silo, memberId, commandDigest: sha256Hex(signed) };
  const token = await tokens.budget(claims);
  const bearer = 'Bearer ' + token.value;
  const settlement = await ensureSettlementCredentials(directory);

  /** Probe the original database connection before accepting a valid report. */
  async function serve(locked: Db, actor: BudgetActor)
  {
    const id = await reserve(actor);
    const counts = { id, inputTokens: 7, outputTokens: 10 };
    const raw = JSON.stringify(counts);
    const effects = vi.spyOn(actor, 'effect');
    const uncertain = vi.spyOn(actor, 'uncertain');
    const probe = vi.spyOn(locked, 'query');
    probe.mockRejectedValueOnce(new Error('No initial lease'));
    await assert.rejects(startPrivateUsage(actor, locked, 0, roles.writer));
    for (const writer of [command.writer, settlement.writer])
      await assert.rejects(startPrivateUsage(actor, locked, 0, writer));
    const listener = await startPrivateUsage(actor, locked, 0, roles.writer);
    const { port } = listener;
    try
    {
      for (const client of [command.gateway, settlement.dispatcher])
      {
        const initialise = usageReporter.bind(null, log, port, client);
        assert.throws(initialise);
        const wrong = { ...client, ca: roles.writer.ca };
        await assert.rejects(submit(port, wrong, fixture.Usage, raw));
      }
      const refusedLimit = await submit(port, roles.gateway, fixture.Usage, signed, bearer);
      assert.equal(refusedLimit, 400);
      for (const path of [fixture.LimitPath, fixture.Settle])
      {
        const refusal = await submit(port, roles.gateway, path, raw);
        assert.equal(refusal, 404);
      }
      for (const field of ['priceTableId', 'model', 'costCents', 'amountCents', 'settledCents'])
      {
        const extra = { ...counts, [field]: field.endsWith('Cents') ? 100 : fixture.Model };
        const refusal = await submit(port, roles.gateway, fixture.Usage, JSON.stringify(extra));
        assert.equal(refusal, 400);
      }
      const invalid = Buffer.from([0xff]);
      const duplicate = '{"id":"' + id + '",' + raw.slice(1);
      const fields = [invalid, duplicate, raw + raw, '{"permitId":"' + id + '"}'];
      for (const field of fields)
      {
        const refusal = await submit(port, roles.gateway, fixture.Usage, field);
        assert.equal(refusal, 400);
      }
      const gateway = usageReporter(log, port, roles.gateway);
      const amount = { ...counts, costCents: 12 };
      await assert.rejects(gateway.reportUsage(amount));
      probe.mockRejectedValueOnce(new Error('Writer lease lost'));
      await assert.rejects(gateway.reportUsage(counts));
      assert.equal(effects.mock.calls.length, 0);
      assert.equal(uncertain.mock.calls.length, 0);
    }
    finally
    {
      await listener.close();
    }
  }

  await runBudget(database, log.store, silo, serve);
}

it('refuses costs, command roles, ambiguous bytes and an unavailable lease', refusesChanges,
  testTimeoutMs);

/** Never follow a redirect, accept another permit or retry a broken exchange locally. */
async function checksReplies()
{
  const { roles, log } = await installation();
  const id = 'c0186be1-3b37-4a86-9aa0-9fdd21e79623';
  const report = { id, inputTokens: 7, outputTokens: 1 };
  const otherId = 'df89343d-cf0e-4f50-b89e-4306450ad4ce';
  const correct = '{"id":"' + id + '"}';
  const extra = '{"id":"' + id + '","costCents":4}';
  const doubled = '{"id":"' + id + '","id":"' + id + '"}';
  const invalid = Buffer.from([0xff]);
  const garbage = Buffer.concat([Buffer.from(correct), invalid]);
  const wrong = '{"id":"' + otherId + '"}';
  const replies = [wrong, doubled, extra, correct + correct, garbage, '{}', ''];
  let received = 0;
  let receivedCredentials = false;

  /** Only the final request receives a valid acknowledgement for its permit. */
  function answer(incoming: IncomingMessage, response: ServerResponse)
  {
    receivedCredentials ||= incoming.headers.authorization !== undefined;
    incoming.resume();
    const index = received++;
    if (index < replies.length)
    {
      response.end(replies[index]);
      return;
    }
    if (index === replies.length)
      response.writeHead(307, { location: fixture.Usage });
    response.end(correct);
  }

  const options = { ...roles.writer, requestCert: true, rejectUnauthorized: true };
  const server = createServer(options, answer);
  server.listen(0, host);
  await once(server, 'listening');
  try
  {
    const address = server.address();
    assert(address && typeof address !== 'string');
    const gateway = usageReporter(log, address.port, roles.gateway);
    for (let index = 0; index <= replies.length; index++)
    {
      await assert.rejects(gateway.reportUsage(report));
      assert.equal(received, index + 1);
    }
    await gateway.reportUsage(report);
    assert.equal(received, replies.length + 2);
    assert.equal(receivedCredentials, false);
  }
  finally
  {
    await server[Symbol.asyncDispose]();
  }
}

it('advances only for one complete acknowledgement of the expected permit', checksReplies,
  testTimeoutMs);

/** Acknowledging an alert must neither authorise a call nor create a charge. */
async function reportsUnmatchedPermit()
{
  const { roles, log, database } = await installation();

  /** Replay the same unknown permit to the active writer and inspect the broker independently. */
  async function serve(locked: Db, actor: BudgetActor)
  {
    const listener = await startPrivateUsage(actor, locked, 0, roles.writer);
    try
    {
      const gateway = usageReporter(log, listener.port, roles.gateway);
      const revision = actor.state.sequence;
      const id = 'e5785018-5b04-4c30-92a7-d3999b009b42';
      const report = { id, inputTokens: 1200, outputTokens: 3000 };
      await gateway.reportUsage(report);
      await gateway.reportUsage(report);
      const alerts = await history(log.store, 'security-' + id, silo);
      assert.equal(alerts.length, 1);
      const alert = alerts[0]?.event;
      assert.equal(alert?.type, fixture.Alert);
      const expected = {
        alertId: id + ':unmatched', severity: fixture.High, reason: fixture.Unmatched,
      };
      assert.deepEqual(alert?.data, expected);
      const effects = await history(log.store, 'effect-' + id, silo);
      assert.equal(effects.length, 0);
      assert.equal(actor.state.sequence, revision);
      assert.equal(actor.state.reservations.length, 0);
    }
    finally
    {
      await listener.close();
    }
  }

  await runBudget(database, log.store, silo, serve);
}

it('acknowledges one alert and never charges a repeated unknown permit', reportsUnmatchedPermit,
  testTimeoutMs);

/** Cross both the month boundary and the three-minute reporting deadline without sleeping. */
function advanceWriter(actor: BudgetActor)
{
  const later = new Date(actor.now());
  later.setUTCMonth(later.getUTCMonth() + 1, 1);
  later.setUTCHours(0, 4, 0, 0);
  const clock = vi.spyOn(actor, 'now');
  clock.mockReturnValue(later);
}

/** Do not expire an outstanding call while an earlier Gateway report still needs replay. */
async function pollsAfterDelivery()
{
  const { roles, log, database, directory } = await installation();

  /** Keep the cursor in the Gateway and all decisions about time in the original actor. */
  async function serve(locked: Db, actor: BudgetActor)
  {
    const sent = await reserve(actor);
    const unsent = await reserve(actor);
    const first = { id: sent, inputTokens: 120, outputTokens: 40 };
    const line = JSON.stringify(first) + '\n';
    const file = join(directory, 'usage.jsonl');
    const cursor = { offset: 0 };
    const listener = await startPrivateUsage(actor, locked, 0, roles.writer);
    try
    {
      const gateway = usageReporter(log, listener.port, roles.gateway);
      const read = ingestUsage.bind(null, gateway, file, cursor);
      const poll = budgetPoll(locked, actor, read, listener.requireIdle);
      const period = vi.spyOn(actor, 'period');
      const expiry = vi.spyOn(actor, 'expire');
      const effects = vi.spyOn(actor, 'effect');
      const revision = actor.state.sequence;
      advanceWriter(actor);
      await writeFile(file, line + '{}\n');
      await assert.rejects(poll());
      assert.equal(cursor.offset, Buffer.byteLength(line));
      assert.equal(period.mock.calls.length, 0);
      assert.equal(expiry.mock.calls.length, 0);
      assert.equal(actor.state.sequence, revision);

      // Leave an incomplete line for the next poll, as the installed non-final reader does.
      await writeFile(file, line + '{');
      await poll();
      assert.equal(cursor.offset, Buffer.byteLength(line));
      assert.equal(effects.mock.calls.length, 1);
      const records = await history(log.store, 'budget-' + silo, silo);
      const current = records.slice(revision);
      assert.equal(current[0]?.event.type, 'budget.period_started');
      assert.equal(current[1]?.event.type, 'budget.reservation_expired');
      assert.equal(current[2]?.event.type, 'budget.settled');
      const released = {
        reservationId: unsent, permitId: unsent, settledCents: 0, outcome: fixture.Unsent,
      };
      assert.deepEqual(current[2]?.event.data, released);
      const saved = await history(log.store, 'effect-' + sent, silo);
      assert.equal(saved[0]?.event.type, fixture.Observed);
      assert.equal(saved[1]?.event.type, fixture.Uncertain);
      const settled = actor.state.sequence;
      await poll();
      assert.equal(actor.state.sequence, settled);
      await assert.rejects(ingestUsage(gateway, file, cursor, true), /incomplete/u);
      assert.equal(period.mock.calls.length, 2);
      assert.equal(expiry.mock.calls.length, 2);
    }
    finally
    {
      await listener.close();
    }
  }

  await runBudget(database, log.store, silo, serve);
}

it('saves complete reports before a period change and expiry', pollsAfterDelivery, testTimeoutMs);

/** Never skip a lease or event-store failure and never start a second batch while one runs. */
async function stopsOnUnavailableOwner()
{
  const { roles, log, database } = await installation();

  /** Interleave service failures at each boundary while keeping the same database session. */
  async function serve(locked: Db, actor: BudgetActor)
  {
    const listener = await startPrivateUsage(actor, locked, 0, roles.writer);
    try
    {
      const lease = vi.spyOn(locked, 'query');
      const broker = vi.spyOn(actor.store, 'head');
      const applyPeriod = actor.period.bind(actor);
      const period = vi.spyOn(actor, 'period');
      const expiry = vi.spyOn(actor, 'expire');
      const reading = Promise.withResolvers<void>();
      const resume = Promise.withResolvers<void>();
      const lost = new Error('Lease unavailable');
      const offline = new Error('Broker unavailable');

      /** Pause the first batch in the same place the Gateway would wait for a receipt. */
      async function pause()
      {
        reading.resolve();
        await resume.promise;
      }

      const ingest = vi.fn<typeof pause>();
      ingest.mockResolvedValue();
      ingest.mockImplementationOnce(pause);
      const poll = budgetPoll(locked, actor, ingest, listener.requireIdle);
      lease.mockRejectedValueOnce(lost);
      await assert.rejects(poll(), lost);
      broker.mockRejectedValueOnce(offline);
      await assert.rejects(poll(), offline);
      assert.equal(ingest.mock.calls.length, 0);
      const pending = poll();
      try
      {
        await Promise.race([reading.promise, pending]);
        await assert.rejects(poll(), /in progress/u);
        assert.equal(ingest.mock.calls.length, 1);
        lease.mockRejectedValueOnce(lost);
      }
      finally
      {
        resume.resolve();
      }
      await assert.rejects(pending, lost);
      assert.equal(period.mock.calls.length, 0);
      const blocked = new Error('Period unavailable');
      period.mockRejectedValueOnce(blocked);
      await assert.rejects(poll(), blocked);

      /** Simulate losing the writer session after a valid period change. */
      async function dropSession()
      {
        await applyPeriod();
        lease.mockRejectedValueOnce(lost);
      }

      period.mockImplementationOnce(dropSession);
      await assert.rejects(poll(), lost);
      assert.equal(expiry.mock.calls.length, 0);
      await poll();
      assert.equal(expiry.mock.calls.length, 1);
      await listener.close();
      await assert.rejects(poll(), /listener closed/u);
      assert.equal(expiry.mock.calls.length, 1);
    }
    finally
    {
      await listener.close();
    }
  }

  await runBudget(database, log.store, silo, serve);
}

it('stops a poll on lease loss, broker outage or a failed period change', stopsOnUnavailableOwner,
  testTimeoutMs);

/** An admitted call has send permission even if its provider reply is still arriving. */
async function reservedSend(actor: BudgetActor)
{
  const id = await reserve(actor);
  const reservation = actor.state.reservations.at(-1);
  assert(reservation);
  const dispatch = {
    callId: id, decisionId: 'decision-' + id, bodyDigest: '1'.repeat(64),
    reservationId: id, modelCall: reservation.call,
  };

  /** The test principal keeps its original permission throughout this call. */
  function confirmAccess()
  {
    return Promise.resolve();
  }

  await actor.admitDispatch(dispatch, confirmAccess);
  return id;
}

/** Hold the body back after TLS authentication and acceptance of the request headers. */
async function startReport(port: number, credentials: BudgetCommandCredentials)
{
  const headers = { expect: '100-continue' };
  const options = {
    ...credentials, host, port, method: 'POST', path: fixture.Usage, headers, agent: false as const,
  };
  const operation = request(options);
  const accepted = Promise.withResolvers<void>();
  operation.once('continue', accepted.resolve);
  operation.once('error', accepted.reject);
  operation.flushHeaders();
  await accepted.promise;
  return operation;
}

/** An idle reader must not expire a call while its accepted report is still in flight. */
async function keepsEarlierReportFirst(duringPeriod: boolean)
{
  const { directory, roles, log, database } = await installation();

  /** Make the first report arrive during a poll that has no remaining local lines. */
  async function serve(locked: Db, actor: BudgetActor)
  {
    const id = await reservedSend(actor);
    const file = join(directory, 'usage.jsonl');
    await writeFile(file, '');
    const listener = await startPrivateUsage(actor, locked, 0, roles.writer);
    const gateway = usageReporter(log, listener.port, roles.gateway);
    const reader = ingestUsage.bind(null, gateway, file);
    const poll = budgetPoll(locked, actor, reader, listener.requireIdle);
    let operation: ClientRequest | undefined;
    const change = actor.period.bind(actor);

    /** Exercise a report accepted after the period check but before the expiry pass. */
    async function startDuringPeriod()
    {
      await change();
      operation = await startReport(listener.port, roles.gateway);
    }

    try
    {
      advanceWriter(actor);
      const revision = actor.state.sequence;
      if (duringPeriod)
      {
        const period = vi.spyOn(actor, 'period');
        period.mockImplementationOnce(startDuringPeriod);
      }
      else
        operation = await startReport(listener.port, roles.gateway);
      await assert.rejects(poll(), /report in progress/u);
      assert(operation);
      const before = await history(log.store, 'effect-' + id, silo);
      const after = actor.state.sequence;
      const reply = Promise.withResolvers<IncomingMessage>();
      operation.once('response', reply.resolve);
      operation.once('error', reply.reject);
      const measured = { id, inputTokens: 17, outputTokens: 1 };
      operation.end(JSON.stringify(measured));
      const response = await reply.promise;
      response.resume();
      assert.equal(response.statusCode, 200);
      assert.equal(before[0]?.event.type, undefined);
      assert.equal(after, duringPeriod ? revision + 1 : revision);
      await poll();
      const effects = await history(log.store, 'effect-' + id, silo);
      assert.equal(effects[0]?.event.type, fixture.Observed);
      assert.equal(effects[1]?.event.type, fixture.Uncertain);
    }
    finally
    {
      operation?.destroy();
      await listener.close();
    }
  }

  await runBudget(database, log.store, silo, serve);
}

it.each([false, true])('records an accepted usage upload before expiry, during period change = %s',
  keepsEarlierReportFirst, testTimeoutMs);
