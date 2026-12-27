/** @file Protect the order of local usage, period changes and reservation expiry. */

import assert from 'node:assert/strict';

import { it, vi } from 'vitest';

import { isEventStoreUnavailable } from '@opencrane/event-store/nats-connection';
import { natsFixture } from '@opencrane/event-store/testing';

import { localBudgetPoll } from '../../src/usage/poll.ts';

/** Count checks on the original session and calls to each writer operation. */
function installedWriter()
{
  function probe()
  {
    const empty = { rows: [] };
    return Promise.resolve(empty);
  }

  function transaction(): never
  {
    throw new Error('The writer must check the locked session directly');
  }

  const query = vi.fn(probe);
  const locked = { query, transaction };
  const head = vi.fn<() => Promise<number>>();
  head.mockResolvedValue(0);
  const ingest = vi.fn<() => Promise<void>>();
  ingest.mockResolvedValue();
  const period = vi.fn<() => Promise<void>>();
  period.mockResolvedValue();
  const expire = vi.fn<() => Promise<void>>();
  expire.mockResolvedValue();
  const writer = { store: { head }, period, expire };
  const { begin, lostLease } = localBudgetPoll(locked, writer);

  async function poll(reader: () => Promise<void>, gateway?: () => void)
  {
    const read = await begin();
    gateway?.();
    await read(reader);
    return read;
  }

  return { poll, lostLease, query, head, ingest, period, expire };
}

/** Wait for delivery and check the same session at each step. */
async function oneReader()
{
  const { poll, query, head, ingest, period, expire } = installedWriter();
  const reading = Promise.withResolvers<void>();
  const resume = Promise.withResolvers<void>();

  async function pause()
  {
    reading.resolve();
    await resume.promise;
  }

  ingest.mockImplementationOnce(pause);
  const gateway = vi.fn<() => void>();
  const pending = poll(ingest, gateway);
  try
  {
    await Promise.race([reading.promise, pending]);
    await assert.rejects(poll(ingest), /already in progress/u);
    assert.equal(query.mock.calls.length, 1);
    const initialProbe = ['SELECT 1'];
    assert.deepEqual(query.mock.calls[0], initialProbe);
    assert.ok(query.mock.invocationCallOrder[0]! < gateway.mock.invocationCallOrder[0]!);
    assert.ok(gateway.mock.invocationCallOrder[0]! < head.mock.invocationCallOrder[0]!);
    assert.ok(head.mock.invocationCallOrder[0]! < ingest.mock.invocationCallOrder[0]!);
    assert.equal(ingest.mock.calls.length, 1);
    assert.equal(period.mock.calls.length, 0);
    assert.equal(expire.mock.calls.length, 0);
  }
  finally
  {
    resume.resolve();
  }
  const read = await pending;
  await assert.rejects(read(ingest), /already used/u);
  assert.equal(query.mock.calls.length, 3);
  assert.ok(ingest.mock.invocationCallOrder[0]! < query.mock.invocationCallOrder[1]!);
  assert.ok(query.mock.invocationCallOrder[1]! < period.mock.invocationCallOrder[0]!);
  assert.ok(period.mock.invocationCallOrder[0]! < query.mock.invocationCallOrder[2]!);
  assert.ok(query.mock.invocationCallOrder[2]! < expire.mock.invocationCallOrder[0]!);
  assert.equal(expire.mock.calls.length, 1);
}

/** Get the actual error that lets the installed process tolerate a short outage. */
async function eventStoreOutage(): Promise<Error>
{
  const events = await natsFixture();
  const expired = 0;
  try
  {
    await events.store.head(undefined, expired);
    assert.fail('An expired event store read succeeded');
  }
  catch (failure)
  {
    if (!(failure instanceof Error))
      throw failure;
    assert.ok(isEventStoreUnavailable(failure));
    return failure;
  }
  finally
  {
    await events.close();
  }
}

/** Even an outage-shaped error must stop admission when the lease probe raised it. */
async function fatalSessionLoss()
{
  const lost = await eventStoreOutage();

  function isFatal(failure: Error)
  {
    assert.equal(failure.cause, lost);
    assert.equal(isEventStoreUnavailable(failure), false);
    return true;
  }

  const beforeRead = installedWriter();
  const gateway = vi.fn<() => void>();
  beforeRead.query.mockRejectedValueOnce(lost);
  await assert.rejects(beforeRead.poll(beforeRead.ingest, gateway), isFatal);
  assert.equal(beforeRead.lostLease(), true);
  await assert.rejects(beforeRead.poll(beforeRead.ingest, gateway), isFatal);
  assert.equal(beforeRead.query.mock.calls.length, 1);
  assert.equal(beforeRead.head.mock.calls.length, 0);
  assert.equal(gateway.mock.calls.length, 0);

  const beforePeriod = installedWriter();

  function loseDuringDelivery()
  {
    beforePeriod.query.mockRejectedValueOnce(lost);
    return Promise.resolve();
  }

  await assert.rejects(beforePeriod.poll(loseDuringDelivery), isFatal);
  assert.equal(beforePeriod.lostLease(), true);
  assert.equal(beforePeriod.period.mock.calls.length, 0);
  assert.equal(beforePeriod.expire.mock.calls.length, 0);

  const beforeExpiry = installedWriter();

  function loseDuringPeriod()
  {
    beforeExpiry.query.mockRejectedValueOnce(lost);
    return Promise.resolve();
  }

  beforeExpiry.period.mockImplementationOnce(loseDuringPeriod);
  await assert.rejects(beforeExpiry.poll(beforeExpiry.ingest), isFatal);
  assert.equal(beforeExpiry.lostLease(), true);
  assert.equal(beforeExpiry.expire.mock.calls.length, 0);
}

/** The caller must see each broker failure unchanged and can retry an interrupted read. */
async function failedDelivery()
{
  const { poll, lostLease, head, ingest, period, expire } = installedWriter();
  const outage = await eventStoreOutage();
  head.mockRejectedValueOnce(outage);
  await assert.rejects(poll(ingest), outage);
  assert.equal(ingest.mock.calls.length, 0);
  ingest.mockRejectedValueOnce(outage);
  await assert.rejects(poll(ingest), outage);
  assert.equal(lostLease(), false);
  assert.equal(period.mock.calls.length, 0);
  assert.equal(expire.mock.calls.length, 0);
  await poll(ingest);
  assert.equal(expire.mock.calls.length, 1);
}

it('waits for one local reader before a period change and expiry', oneReader);
it('distinguishes a lost session from a retryable outage at every probe', fatalSessionLoss);
it('stops on failed delivery and leaves ordinary event store outages retryable', failedDelivery);
