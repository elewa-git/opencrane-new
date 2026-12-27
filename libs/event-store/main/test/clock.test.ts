import { expect, it, vi } from 'vitest';
import { jetstream, jetstreamManager, type StreamInfo } from '@nats-io/jetstream';
import { TimeoutError } from '@nats-io/transport-node';
import { setImmediate } from 'node:timers/promises';
import { EventStore, readBeforeDeadline } from '../src/jetstream.ts';
import { systemClock } from '../src/clock.ts';
import { manualClock, natsFixture, shortenDuplicateWindow } from './testing.ts';

async function manualSleep() {
  const clock = manualClock();
  let awake = false;
  function wake() {
    awake = true;
  }
  const sleeping = clock.sleep(20).then(wake);
  clock.advance(19);
  await setImmediate();
  expect(awake).toBe(false);
  clock.advance(1);
  await sleeping;
  expect(clock.now()).toBe(20);
}
it('wakes a manual sleep only when its time arrives', manualSleep);

async function abortSleep() {
  const clock = manualClock();
  const controller = new AbortController();
  const sleeping = clock.sleep(20, controller.signal);
  const refused = expect(sleeping).rejects.toThrow('cancelled');
  controller.abort(new Error('cancelled'));
  await refused;
  clock.advance(20);
}
it('cancels manual sleeps', abortSleep);

async function stoppedRead() {
  const clock = manualClock();
  const pending = Promise.withResolvers<number>();
  function read() {
    return pending.promise;
  }
  const result = readBeforeDeadline(read, 2000, undefined, clock);
  await setImmediate();
  clock.advance(1999);
  pending.resolve(42);
  await expect(result).resolves.toBe(42);
}
it('keeps a pending read alive while its manual deadline has not arrived', stoppedRead);

async function expiredRead() {
  const clock = manualClock();
  function read(): Promise<never> {
    return new Promise<never>(() => {});
  }
  const result = readBeforeDeadline(read, 2000, undefined, clock);
  const refused = expect(result).rejects.toThrow();
  clock.advance(2001);
  await refused;
}
it('stops an unanswered read when the manual deadline passes', expiredRead);

async function fixtureClock() {
  const clock = manualClock();
  const fixture = await natsFixture({ clock });
  try {
    expect(fixture.store.clock).toBe(clock);
    expect(fixture.reader.clock).toBe(clock);
    expect(await fixture.store.head()).toBe(0);
  } finally {
    await fixture.close();
  }
}
it('hands the selected clock to both fixture stores', fixtureClock);

/** Only the selected disposable broker should forget duplicate identifiers quickly. */
async function isolatedDuplicateWindow()
{
  const stream = 'EVENTS';
  const first = await natsFixture();
  try {
    const other = await natsFixture();
    try {
      const selected = await jetstreamManager(first.connection);
      const untouched = await jetstreamManager(other.connection);
      const initial = await selected.streams.info(stream);
      const defaultWindow = expect(initial.config.duplicate_window);
      defaultWindow.toBe(120_000_000_000);

      await shortenDuplicateWindow(first.connection);
      const current = await selected.streams.info(stream);
      const shortened = expect(current.config.duplicate_window);
      shortened.toBe(100_000_000);
      const second = await untouched.streams.info(stream);
      const original = expect(second.config.duplicate_window);
      original.toBe(120_000_000_000);
    } finally {
      await other.close();
    }
  } finally {
    await first.close();
  }
}
it('shortens the duplicate window on just one empty test broker', isolatedDuplicateWindow);

async function abortGlobalHead() {
  const clock = manualClock();
  const fixture = await natsFixture();
  try {
    const manager = await jetstreamManager(fixture.connection);
    const client = jetstream(fixture.connection);
    const store = new EventStore(client, manager, manager, clock);
    const pending = Promise.withResolvers<StreamInfo>();
    const info = vi.spyOn(manager.streams, 'info');
    info.mockReturnValue(pending.promise);
    const sleep = vi.spyOn(clock, 'sleep');
    const stop = new AbortController();
    const reason = new TimeoutError();
    const head = store.head(undefined, Infinity, false, stop.signal);
    function captureFailure(error: unknown) {
      return error;
    }
    const rejection = head.catch(captureFailure);
    const deadlineSignal = sleep.mock.calls[0]?.[1];
    expect(info).toHaveBeenCalledWith('EVENTS');
    expect(deadlineSignal?.aborted).toBe(false);

    stop.abort(reason);
    const outcome = await Promise.race([rejection, setImmediate()]);
    expect(outcome).toBe(reason);
    expect(deadlineSignal?.aborted).toBe(true);

    pending.reject(new TimeoutError());
    clock.advance(1000);
    await setImmediate();
    expect(info).toHaveBeenCalledTimes(1);
    expect(sleep).toHaveBeenCalledTimes(1);
  } finally {
    await fixture.close();
  }
}
it('cancels a pending global head read and its deadline without retrying', abortGlobalHead);

async function realClock() {
  const started = performance.now();
  expect(systemClock.now()).toBeGreaterThanOrEqual(started);
  await systemClock.sleep(1);
  const controller = new AbortController();
  controller.abort();
  await expect(systemClock.sleep(1000, controller.signal)).rejects.toThrow();
}
it('uses the existing monotonic time and cancellable real timers by default', realClock);
