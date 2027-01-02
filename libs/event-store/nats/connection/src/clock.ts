/**
 * @file Let event store code measure deadlines and wait without depending on real time.
 *
 * Tests supply their own clock and move it forward.
 */
import { setTimeout } from 'node:timers/promises';

/** Measure time and wait. Both use the same clock so a deadline and its wait agree. */
export interface Clock {
  /** Give the current time in milliseconds. It never moves backwards and is not a date. */
  now(): number;
  /** Wait for this many milliseconds, or reject at once when the signal is cancelled. */
  sleep(milliseconds: number, signal?: AbortSignal): Promise<void>;
}

/** Read a clock that never moves backwards. */
function now(): number {
  return performance.now();
}

/** Wait for the given time, or stop early when the caller cancels. */
async function sleep(milliseconds: number, signal?: AbortSignal): Promise<void> {
  const options = signal ? { signal } : undefined;
  await setTimeout(milliseconds, undefined, options);
}

/** Use the process's real clock and timers outside tests. */
export const systemClock: Clock = { now, sleep };
