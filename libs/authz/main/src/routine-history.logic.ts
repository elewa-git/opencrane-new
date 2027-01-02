/** @file Replay saved Routine events so that permission checks agree with the Routine list. */
import { RoutineEventType } from '@opencrane/events-routines-records';
import { foldRoutine } from '@opencrane/events-routines-state';
import type { RoutineState } from '@opencrane/events-routines-state/models/routine-state';
import type { EventEnvelope } from '@opencrane/events-envelope/types';

/** Read one field from an event whose data has not been checked yet. */
export function field(event: EventEnvelope, name: string): EventEnvelope['data'][string]
{
  if (typeof event.data !== 'object' || event.data === null) {
    throw new Error('Invalid routine access record');
  }
  return event.data[name];
}

/**
 * Apply the next Routine event. A repeated result for an earlier run is checked against that run,
 * then ignored. The caller must keep `completedRuns` for the whole replay.
 */
export function foldRoutineHistory(state: RoutineState | undefined, event: EventEnvelope,
  completedRuns: Map<string, NonNullable<RoutineState['activeRun']>>)
{
  if (!state || event.type !== RoutineEventType.Finished) {
    return foldRoutine(state, event);
  }
  const occurrenceId = field(event, 'occurrenceId');
  if (typeof occurrenceId !== 'string') {
    throw new Error('Invalid routine occurrence');
  }
  const originalRun = completedRuns.get(occurrenceId);
  if (originalRun) {
    // Check the original run's binding before ignoring a later outcome, as the projection does.
    const originalState = { ...state, activeRun: originalRun, lastRun: null,
      appliedEventIds: [] };
    foldRoutine(originalState, event);
    return state;
  }
  const next = foldRoutine(state, event);
  if (state.activeRun && next.lastRun?.occurrenceId === state.activeRun.occurrenceId) {
    completedRuns.set(state.activeRun.occurrenceId, state.activeRun);
  }
  return next;
}
