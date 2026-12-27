/** @file Control the wall and monotonic clocks while Server waits for a Computer to pause. */

import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';

import { vi } from 'vitest';
import { z } from 'zod';

import { readComputerControl } from '@opencrane/auth-computers/summary';
import type { ComputerControl } from '@opencrane/auth-computers/models/computer-control';
import type { EventStore } from '@opencrane/event-store/jetstream';

// Keep exact milliseconds so strict deadline comparisons do not depend on rounding.
const monotonicStart = 2_768;
const pollLimit = 200;
const pollIntervalMs = 10;
const observedKeyPrefix = '["test","assistant"';
const observationKey = z.string();

type ObservationCount = {
  /** Follow the same collection as the watcher removes a finished request. */
  readonly size: number;
};

/** Keep the live collection so the test can observe a later removal. */
function isObservationMap<Value>(value: Value)
{
  return value instanceof Map;
}

const observationMap = z.custom<ObservationCount>(isObservationMap);

/** Start both clocks at the request and advance them together unless the wall clock changes. */
export function takeoverClock(requestedAt: string)
{
  const wallStart = Date.parse(requestedAt);
  const wall = vi.spyOn(Date, 'now');
  wall.mockReturnValue(wallStart);
  const monotonic = vi.spyOn(performance, 'now');
  monotonic.mockReturnValue(monotonicStart);

  /** Move elapsed time independently of any change to the system clock. */
  function advance(elapsed: number, wallElapsed = elapsed)
  {
    wall.mockReturnValue(wallStart + wallElapsed);
    monotonic.mockReturnValue(monotonicStart + elapsed);
  }

  return { advance };
}

/** Read the saved phase until the watcher confirms the expected change. */
export async function waitForControl(store: EventStore, phase: ComputerControl['phase'])
{
  let control: ComputerControl | undefined;
  for (let attempt = 0; attempt < pollLimit; attempt++) {
    control = await readComputerControl(store, 'test', 'assistant');
    if (control?.phase === phase)
      return control;
    await delay(pollIntervalMs);
  }
  assert.equal(control?.phase, phase);
  throw new Error('Control did not reach the expected phase');
}

/** Observe the test assistant's deadline entries without exposing them from the service. */
export function trackPauseObservations()
{
  const writes = vi.spyOn(Map.prototype, 'set');

  /** Find the collection that received the test assistant's first pause request. */
  function retained(): ObservationCount | undefined
  {
    for (let index = 0; index < writes.mock.calls.length; index++) {
      const key = observationKey.safeParse(writes.mock.calls[index]?.[0]);
      if (!key.success || !key.data.startsWith(observedKeyPrefix))
        continue;

      const collection = observationMap.safeParse(writes.mock.contexts[index]);
      if (collection.success)
        return collection.data;
    }
    return undefined;
  }

  return retained;
}
