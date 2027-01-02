/** @file Let Server check the remaining wait and release a completed pause request. */
import type { EventStore } from '@opencrane/event-store/jetstream';
import { deadlines, pauseDeadline } from './bridge-pause-time.ts';
import type { Control } from './pause.types.ts';

/** Use the same clock for the bridge wait and the conditional append. */
export function pauseTimeRemaining(store: EventStore, silo: string, control: Control)
{
  const deadline = pauseDeadline(store, silo, control);
  return Math.max(0, deadline - performance.now());
}

/** Release only the completed observation for this store, silo and assistant. */
export function forgetPauseDeadline(store: EventStore, silo: string, assistantId: string)
{
  const key = JSON.stringify([silo, assistantId]);
  const observed = deadlines.get(store);
  observed?.delete(key);
}
