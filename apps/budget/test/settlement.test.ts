/** @file Check which saved references reach the writer on Budget’s private port. */
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { request } from 'node:http';
import { setImmediate as nextTurn } from 'node:timers/promises';

import { it, onTestFinished } from 'vitest';
import { natsFixture } from '@opencrane/event-store/testing';

import { startSettlement } from '../src/settlement.ts';

const post = 'POST';
const unrecognised = 404;
const refused = 403;
const accepted = 200;
const missingAudit = 503;
const eventId = 'saved-event';
const permitId = 'saved-permit';
const subject = 'computer-1';

async function serve()
{
  const nats = await natsFixture();
  const settled: string[][] = [];
  const losses: string[][] = [];

  function settleRecorded(permit: string, event: string)
  {
    settled.push([permit, event]);
    return Promise.resolve();
  }

  function computerLostRecorded(stream: string, event: string)
  {
    losses.push([stream, event]);
    return Promise.resolve();
  }

  const writer = {
    silo: 'test', store: nats.store, settleRecorded, computerLostRecorded,
  };
  const budget = await startSettlement(writer, 0);

  async function close()
  {
    await budget.close();
    await nats.close();
  }
  onTestFinished(close);
  return { budget, writer, settled, losses };
}

async function passesReferencesOnly()
{
  const { budget, settled, losses } = await serve();
  const url = new URL(budget.url);
  assert.equal(url.hostname, '127.0.0.1');
  const payment = { method: post, body: JSON.stringify({ permitId, eventId }) };
  const loss = { method: post, body: JSON.stringify({ subject, eventId }) };
  const charged = await fetch(budget.url + '/settle', payment);
  assert.equal(charged.status, accepted);
  assert.equal(await charged.text(), '{}');
  const lost = await fetch(budget.url + '/computer-lost', loss);
  assert.equal(lost.status, accepted);
  assert.equal(await lost.text(), '{}');
  assert.deepEqual(settled, [[permitId, eventId]]);
  assert.deepEqual(losses, [[subject, eventId]]);
}

async function refusesOtherOperations()
{
  const { budget, settled, losses } = await serve();
  const payment = { method: post, body: JSON.stringify({ permitId, eventId }) };
  const paths = ['/budgets', '/authorize', '/v1/responses', '/settle?extra=1', '/jwks.json'];
  for (const path of paths)
  {
    const reply = await fetch(budget.url + path, payment);
    assert.equal(reply.status, unrecognised);
  }
  const wrongVerb = await fetch(budget.url + '/settle');
  assert.equal(wrongVerb.status, unrecognised);
  const bodies = [
    '{"permitId":"permit","eventId":"first","eventId":"second"}',
    JSON.stringify({ permitId, eventId, amountCents: 10 }),
    JSON.stringify({ permitId, eventId, subject }),
  ];
  for (const body of bodies)
  {
    const request = { method: post, body };
    const reply = await fetch(budget.url + '/settle', request);
    assert.equal(reply.status, refused);
    const id = reply.headers.get('x-request-id');
    assert.ok(id);
    assert.equal(reply.headers.get('x-opencrane-decision'), 'refused');
  }
  assert.deepEqual(settled, []);
  assert.deepEqual(losses, []);
}

async function refusesWithoutAudit()
{
  const { budget, writer } = await serve();
  function unavailable(): Promise<never>
  {
    return Promise.reject(new Error('private storage error'));
  }
  writer.store.append = unavailable;
  const request = { method: post, body: '{}' };
  const reply = await fetch(budget.url + '/computer-lost', request);
  assert.equal(reply.status, missingAudit);
  const message = await reply.text();
  assert.equal(message, '{"error":"Decision audit unavailable"}');
}

async function releasesThePort()
{
  const { budget, writer } = await serve();
  const port = Number(new URL(budget.url).port);
  await assert.rejects(startSettlement(writer, port), /EADDRINUSE/u);
  await budget.close();
  await budget.close();
  const replacement = await startSettlement(writer, port);
  await replacement.close();
}

it('passes only the saved references to the two budget operations', passesReferencesOnly);
it('rejects extra fields, duplicate keys and unrelated requests', refusesOtherOperations);
it('keeps a failed refusal audit visible to the caller', refusesWithoutAudit);
it('fails on a port collision and releases the port after shutdown', releasesThePort);

async function stopsIncompletePayment()
{
  const { budget, settled } = await serve();
  const headers = { expect: '100-continue', 'content-length': '1' };
  const pending = request(budget.url + '/settle', { method: post, headers });
  const interrupted = Promise.withResolvers<NodeJS.ErrnoException>();
  pending.once('error', interrupted.resolve);

  function discardRequest()
  {
    pending.destroy();
  }
  onTestFinished(discardRequest);
  pending.flushHeaders();
  await once(pending, 'continue');
  await budget.close();
  const failure = await interrupted.promise;
  assert.equal(failure.code, 'ECONNRESET');
  assert.deepEqual(settled, []);
}

async function drainsDisconnectedPayment()
{
  const { budget, writer } = await serve();
  const started = Promise.withResolvers<void>();
  const finish = Promise.withResolvers<void>();
  let closed = false;

  async function delayedCharge()
  {
    started.resolve();
    await finish.promise;
  }
  writer.settleRecorded = delayedCharge;
  const payment = request(budget.url + '/settle', { method: post });
  const interrupted = Promise.withResolvers<NodeJS.ErrnoException>();
  payment.once('error', interrupted.resolve);
  payment.end(JSON.stringify({ permitId, eventId }));
  await started.promise;
  payment.destroy();
  await interrupted.promise;

  async function releaseLease()
  {
    await budget.close();
    closed = true;
  }
  const shutdown = releaseLease();
  const repeated = releaseLease();
  try
  {
    await nextTurn();
    assert.equal(closed, false);
  }
  finally
  {
    finish.resolve();
    await Promise.all([shutdown, repeated]);
  }
  assert.equal(closed, true);
}

it('closes an incomplete payment without asking the writer to charge', stopsIncompletePayment);
it('keeps the lease for a disconnected payment during both close calls', drainsDisconnectedPayment);
