/** @file Exercise writer startup and failure with a real event log and a controlled lease. */
import assert from 'node:assert/strict';

import { afterEach, it, onTestFinished, vi } from 'vitest';

import { natsFixture } from '@opencrane/event-store/testing';
import type { BudgetActor } from '@opencrane/models/budget-actor';
import type { Db } from '@opencrane/projections/db';

import { runBudget } from '../src/main.ts';

class Lease implements Db
{
  held = false;
  readonly connection: Db;

  constructor()
  {
    this.connection = { query: this.query, transaction: this.transaction };
  }

  async lock<Result>(name: string, work: (db: Db) => Promise<Result>): Promise<Result>
  {
    assert.equal(name, 'budget-leader:test');
    assert.equal(this.held, false);
    this.held = true;
    try
    {
      return await work(this.connection);
    }
    finally
    {
      this.held = false;
    }
  }

  query(this: void): Promise<never>
  {
    throw new Error('Budget state must come from events');
  }

  transaction(this: void): Promise<never>
  {
    throw new Error('Budget startup must not write a projection');
  }
}

function restore()
{
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
}

afterEach(restore);

async function openLog()
{
  const events = await natsFixture();
  onTestFinished(events.close);
  return events.store;
}

async function servesInsideLease()
{
  vi.stubEnv('DEFAULT_PAYING_GROUP_ID', undefined);
  const store = await openLog();
  const database = new Lease();
  let served = false;

  async function serve(locked: Db, actor: BudgetActor)
  {
    assert.equal(locked, database.connection);
    assert.equal(database.held, true);
    assert.equal(actor.store, store);
    assert.equal(actor.silo, 'test');
    assert.equal(actor.state.dailyCeilingCents, 2000);
    assert.equal(actor.state.ceilingCents, 20000);
    assert.equal(actor.state.defaultPayingGroupId, 'installation-default');
    assert.ok(actor.state.periodStart);
    await store.head('budget-test');
    assert.equal(database.held, true);
    served = true;
  }

  await runBudget(database, store, 'test', serve);
  assert.equal(served, true);
  assert.equal(database.held, false);
}

async function refusesFailedStartup()
{
  const store = await openLog();
  const database = new Lease();
  const failure = new Error('Replay stopped');

  function interruptReplay(): never
  {
    assert.equal(database.held, true);
    throw failure;
  }

  const read = vi.spyOn(store, 'readStream');
  read.mockImplementationOnce(interruptReplay);
  const serve = vi.fn<(locked: Db, actor: BudgetActor) => Promise<void>>();
  await assert.rejects(runBudget(database, store, 'test', serve), failure);
  assert.equal(serve.mock.calls.length, 0);
  assert.equal(database.held, false);
}

async function releasesAfterFailure()
{
  vi.stubEnv('DEFAULT_PAYING_GROUP_ID', 'finance');
  const store = await openLog();
  const database = new Lease();
  const failure = new Error('Service stopped');

  async function serve(locked: Db, actor: BudgetActor)
  {
    assert.equal(locked, database.connection);
    assert.equal(actor.state.defaultPayingGroupId, 'finance');
    await store.head('budget-test');
    assert.equal(database.held, true);
    throw failure;
  }

  await assert.rejects(runBudget(database, store, 'test', serve), failure);
  assert.equal(database.held, false);
}

it('starts the default writer before serving and waits for shutdown', servesInsideLease);
it('releases leadership without serving when replay fails', refusesFailedStartup);
it('uses the configured payer and releases leadership after a service failure', releasesAfterFailure);

/** Cancelling a wait must never hide failure once the writer has acquired its lease. */
async function interruptedReplay()
{
  const database = new Lease();
  const store = await openLog();
  const signal = new AbortController();
  const waiting = { signal: signal.signal, timeoutMs: 2000 };
  const failure = new Error('Failed while stopping');

  function stopReplay(): never
  {
    signal.abort();
    throw failure;
  }

  const read = vi.spyOn(store, 'readStream');
  read.mockImplementationOnce(stopReplay);
  const serve = vi.fn<(locked: Db, actor: BudgetActor) => Promise<void>>();
  await assert.rejects(runBudget(database, store, 'test', serve, waiting), failure);
  assert.equal(serve.mock.calls.length, 0);
  assert.equal(database.held, false);
}

it('keeps the original replay failure during a shutdown', interruptedReplay);
