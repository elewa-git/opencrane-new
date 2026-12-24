import { setTimeout as delay } from 'node:timers/promises';
import { expect, vi } from 'vitest';
import { readComputerControl } from '@opencrane/auth/computer-summary';
import type { EventStore } from '@opencrane/event-store/jetstream';

export function takeoverClock(requestedAt: string) {
  const wallStart = Date.parse(requestedAt);
  // Use exact milliseconds so strict deadline comparisons do not depend on rounding.
  const monotonicStart = 2768;
  const wall = vi.spyOn(Date, 'now').mockReturnValue(wallStart);
  const monotonic = vi.spyOn(performance, 'now').mockReturnValue(monotonicStart);
  function advance(elapsed: number, wallElapsed = elapsed) {
    wall.mockReturnValue(wallStart + wallElapsed);
    monotonic.mockReturnValue(monotonicStart + elapsed);
  }
  return { advance };
}

export async function waitForControl(store: EventStore, phase: string) {
  let control;
  for (let attempt = 0; attempt < 200; attempt++) {
    control = await readComputerControl(store, 'test', 'assistant');
    if (control?.phase === phase) return control;
    await delay(10);
  }
  expect(control?.phase).toBe(phase);
  throw new Error('Control did not reach the expected phase');
}

// Inspect retained entries without adding a server API just for tests.
export function trackPauseObservations() {
  const writes = vi.spyOn(Map.prototype, 'set');
  function retained() {
    for (let index = 0; index < writes.mock.calls.length; index++) {
      const key: unknown = writes.mock.calls[index]?.[0];
      if (typeof key === 'string' && key.startsWith('["test","assistant"')) {
        const context: unknown = writes.mock.contexts[index];
        if (context instanceof Map) return context;
      }
    }
    return undefined;
  }
  return retained;
}
