/** @file Advance workspace countdowns without freezing keyboard focus in the next test. */

import { vi } from 'vitest';

/**
 * Simulate each interval and the animation frames that jsdom schedules with it.
 * Restoring an interval alone can leave jsdom waiting for a frame that never runs.
 * Call vi.useRealTimers() after destroying the workspace.
 */
export function useWorkspaceClock(): void
{
  const clock: Parameters<typeof vi.useFakeTimers>[0] = {
    toFake: ['setInterval', 'clearInterval', 'requestAnimationFrame', 'cancelAnimationFrame'],
  };
  vi.useFakeTimers(clock);
}
