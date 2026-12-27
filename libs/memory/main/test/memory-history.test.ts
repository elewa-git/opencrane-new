/** @file Check that reused Memory events still respect the silo, deadline and access position. */

import assert from 'node:assert/strict';
import { it, onTestFinished } from 'vitest';

import { countReads, event, natsFixture } from '@opencrane/event-store/testing';
import { memoryHistory, memoryHistoryAt } from '../src/memory-history.ts';

const readBudgetMs = 1_000;

/** Compare snapshots before and after the caller changes its copy of the first event. */
async function reusesCheckedHistory()
{
  const fixture = await natsFixture();
  onTestFinished(fixture.close);
  const first = event('first');
  await fixture.seed([first]);
  const reads = countReads(fixture.store);
  const saved = await memoryHistory(fixture.store, first.subject, first.silo);
  const original = saved[0];
  assert.ok(original);
  const position = original.sequence;
  original.event.type = `modified-${first.type}`;
  const second = event('second');
  await fixture.seed([second]);
  const current = await memoryHistory(fixture.store, first.subject, first.silo);
  assert.equal(current.length, 2);
  assert.equal(current[0]?.event.type, first.type);
  const laterRead = reads.calls[1];
  assert.equal(laterRead?.fromSequence, position + 1);
  assert.equal(laterRead?.rows, 1);
  const earlier = await memoryHistoryAt(fixture.store, first.silo, first.subject,
    position, performance.now() + readBudgetMs);
  assert.deepEqual(earlier, [current[0]]);
}

it('reads only later Memory history and keeps each access check at its original position',
  reusesCheckedHistory);

/** Stop a second silo from receiving another installation's saved history. */
async function refusesForeignHistory()
{
  const fixture = await natsFixture();
  onTestFinished(fixture.close);
  const saved = event('foreign');
  await fixture.seed([saved]);
  const read = memoryHistory(fixture.store, saved.subject, 'foreign');
  await assert.rejects(read, /Stream silo mismatch/u);
}

it('refuses another silo before retaining Memory history', refusesForeignHistory);

/** Enforce an expired deadline even if the stream is already in memory. */
async function refusesExpiredHistory()
{
  const fixture = await natsFixture();
  onTestFinished(fixture.close);
  const saved = event('first');
  await fixture.seed([saved]);
  await memoryHistory(fixture.store, saved.subject, saved.silo);
  const read = memoryHistory(fixture.store, saved.subject, saved.silo, performance.now() - 1);
  await assert.rejects(read, /timeout/u);
}

it('keeps the caller deadline even when Memory history is already saved', refusesExpiredHistory);
