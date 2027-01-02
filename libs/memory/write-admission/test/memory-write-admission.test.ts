/** @file Check write capacity, per-member waits and queue order without starting Server. */
import assert from 'node:assert/strict';
import { afterEach, it, vi } from 'vitest';

import { acquireMemoryWrite, MemoryBusy } from '../src/admission.ts';

type Release = () => void;

const releases: Release[] = [];
const personal = 'personal';
const queueWaitMs = 100;
const queueCapacity = 8;

/** Clear any remaining reservations and restore the clock after each test. */
function cleanup()
{
  for (const release of releases.splice(0)) {
    release();
  }
  vi.useRealTimers();
}
afterEach(cleanup);

/** Track each admitted write so a failed assertion cannot hold a place. */
async function admit(member: string, scope: string): Promise<Release>
{
  const release = await acquireMemoryWrite('test', member, scope);
  releases.push(release);
  return release;
}

/** Release a place early and keep teardown from releasing it twice. */
function releaseWrite(release: Release)
{
  const index = releases.indexOf(release);
  releases.splice(index, 1);
  release();
}

/** Reject duplicate writes while allowing a different member to proceed. */
async function memberLimits()
{
  vi.useFakeTimers();
  const first = await admit('bob', personal);
  await assert.rejects(admit('bob', personal), MemoryBusy);
  const waiting = admit('bob', 'notes');
  const refused = assert.rejects(waiting, MemoryBusy);
  await admit('alice', personal);
  await vi.advanceTimersByTimeAsync(queueWaitMs);
  await refused;
  releaseWrite(first);
  await admit('bob', 'notes');
}

/** Give an available slot to the first waiter allowed to take it. */
async function orderedAdmission()
{
  vi.useFakeTimers();
  const first = await admit('bob', personal);
  await admit('alice', personal);
  await admit('eve', personal);
  await admit('frank', personal);
  const waitingBob = admit('bob', 'group');
  const waitingCarol = admit('carol', personal);
  releaseWrite(first);
  const bobRelease = await waitingBob;
  const newcomer = admit('dave', personal);
  releaseWrite(bobRelease);
  const carolRelease = await waitingCarol;
  releaseWrite(carolRelease);
  await newcomer;
}

/** Give expired requests their place back after a full queue times out. */
async function boundedWait()
{
  vi.useFakeTimers();
  const first = await admit('bob', personal);
  await admit('alice', personal);
  await admit('eve', personal);
  await admit('frank', personal);
  const refusals: Promise<void>[] = [];
  for (let index = 0; index < queueCapacity; index++) {
    const waiting = admit(`waiting-${index}`, personal);
    refusals.push(assert.rejects(waiting, MemoryBusy));
  }
  await assert.rejects(admit('overflow', personal), MemoryBusy);
  await assert.rejects(admit('waiting-0', personal), MemoryBusy);
  await vi.advanceTimersByTimeAsync(queueWaitMs);
  await Promise.all(refusals);
  releaseWrite(first);
  await admit('waiting-0', personal);
}

it('allows one write per member and scope, leaving room for another member', memberLimits);
it('gives a released process slot to the oldest eligible waiting write', orderedAdmission);
it('bounds the queue and removes timed-out writes without occupying a slot', boundedWait);

/** Give a second member a chance while one member requests several scopes. */
async function manyScopesCannotFillQueue()
{
  vi.useFakeTimers();
  await admit('bob', personal);
  await admit('carol', personal);
  await admit('dave', personal);
  const eveRelease = await admit('eve', personal);
  let refusedCount = 0;
  /** Count a refusal only when the queue reported that it was busy. */
  async function countRefusal(waiting: Promise<Release>): Promise<void>
  {
    await assert.rejects(waiting, MemoryBusy);
    refusedCount++;
  }
  const bobWaits: Promise<void>[] = [];
  for (let index = 0; index < queueCapacity; index++) {
    const waiting = admit('bob', `group-${index}`);
    bobWaits.push(countRefusal(waiting));
  }
  const aliceWait = admit('alice', personal);
  const aliceResult = Promise.allSettled([aliceWait]);
  try {
    await vi.advanceTimersByTimeAsync(0);
    assert.equal(refusedCount, queueCapacity - 1);
    await vi.advanceTimersByTimeAsync(20);
    releaseWrite(eveRelease);
    const results = await aliceResult;
    assert.equal(results[0]?.status, 'fulfilled');
  } finally {
    await vi.advanceTimersByTimeAsync(queueWaitMs);
    await Promise.all(bobWaits);
    await aliceResult;
  }
  // Check that an expired queue entry no longer reserves the member's next wait.
  const nextBobWait = admit('bob', 'another-group');
  const nextBobRefusal = assert.rejects(nextBobWait, MemoryBusy);
  await vi.advanceTimersByTimeAsync(queueWaitMs);
  await nextBobRefusal;
}

it('limits one member to one queued write across nine scopes while another member waits',
  manyScopesCannotFillQueue);
