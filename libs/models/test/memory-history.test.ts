import { expect, it, onTestFinished } from 'vitest';
import { countReads, event, natsFixture } from '@opencrane/event-store/testing';
import { memoryHistory, memoryHistoryAt } from '../src/memory-history.ts';

async function reusesCheckedHistory() {
  const fixture = await natsFixture();
  onTestFinished(fixture.close);
  const first = event('first');
  await fixture.seed([first]);
  const reads = countReads(fixture.store);
  const saved = await memoryHistory(fixture.store, first.subject, first.silo);
  const position = saved[0]!.sequence;
  saved[0]!.event.type = 'substituted';
  const second = event('second');
  await fixture.seed([second]);
  const current = await memoryHistory(fixture.store, first.subject, first.silo);
  expect(current).toHaveLength(2);
  expect(current[0]!.event.type).toBe(first.type);
  expect(reads.calls[1]!.fromSequence).toBe(position + 1);
  expect(reads.calls[1]!.rows).toBe(1);
  const earlier = await memoryHistoryAt(fixture.store, first.silo, first.subject,
    position, performance.now() + 1000);
  expect(earlier).toEqual([current[0]]);
}
it('reads only later Memory history and keeps each access check at its original position',
  reusesCheckedHistory);

async function refusesForeignHistory() {
  const fixture = await natsFixture();
  onTestFinished(fixture.close);
  const saved = event('foreign');
  await fixture.seed([saved]);
  const read = memoryHistory(fixture.store, saved.subject, 'foreign');
  await expect(read).rejects.toThrow('Stream silo mismatch');
}
it('refuses another silo before retaining Memory history', refusesForeignHistory);

async function refusesExpiredHistory() {
  const fixture = await natsFixture();
  onTestFinished(fixture.close);
  const saved = event('first');
  await fixture.seed([saved]);
  await memoryHistory(fixture.store, saved.subject, saved.silo);
  const read = memoryHistory(fixture.store, saved.subject, saved.silo, performance.now() - 1);
  await expect(read).rejects.toThrow('timeout');
}
it('keeps the caller deadline even when Memory history is already saved', refusesExpiredHistory);
