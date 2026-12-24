import type { EventStore } from '@opencrane/event-store/jetstream';
import { PausePhase, type Control, type ObservedDeadline } from './pause.types.ts';

/** A clock rollback must never keep the request alive beyond this first observation. */
const pauseLimitMs = 30_000;
const deadlines = new WeakMap<EventStore, Map<string, ObservedDeadline>>();

/** Keep the earliest deadline observed for the same request across polls and reconnects. */
export function pauseDeadline(store: EventStore, silo: string, control: Control)
{
  if (control.phase !== PausePhase.Requested && control.phase !== PausePhase.Pausing)
  {
    return performance.now();
  }
  let observed = deadlines.get(store);
  if (!observed)
  {
    observed = new Map<string, ObservedDeadline>();
    deadlines.set(store, observed);
  }
  const key = JSON.stringify([silo, control.assistantId]);
  const now = performance.now();
  const wallRemaining = Date.parse(control.requestedAt) + pauseLimitMs - Date.now();
  const remaining = Number.isFinite(wallRemaining) ? Math.max(0, wallRemaining) : 0;
  // Keep the first observation across polls and connections. Clock changes can only shorten it.
  const previous = observed.get(key);
  let originalDeadline = Infinity;
  if (previous?.takeoverId === control.takeoverId)
    originalDeadline = previous.deadline;
  const deadline = Math.min(originalDeadline, now + Math.min(pauseLimitMs, remaining));
  const observation = { takeoverId: control.takeoverId, deadline };
  observed.set(key, observation);
  return deadline;
}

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
