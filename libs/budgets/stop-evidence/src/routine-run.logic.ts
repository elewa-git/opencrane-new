/** @file Decide which routine run a pause, a retirement or a loss of access applies to. */
import { routineControlSchema, RoutineEventType } from '@opencrane/events-routines-records';
import type { RoutineState } from '@opencrane/events-routines-state/models/routine-state';
import type { EventEnvelope } from '@opencrane/events-envelope/types';
import { RoutineStatus } from '@opencrane/events-routines-state/models/routine-state';

/** Recognise a pause or retirement that prevents a routine from continuing. */
export function isLifecycleProhibition(event: EventEnvelope)
{
  return event.type === RoutineEventType.Paused || event.type === RoutineEventType.Retired;
}

/** Identify the run that was active before a pause or retirement. */
export function lifecycleRun(state: RoutineState | undefined, event: EventEnvelope)
{
  const control = routineControlSchema.parse(event.data);
  const saved = state?.definition;
  const run = state?.activeRun;
  // Bind the prohibition to the run occupied before this lifecycle change was saved.
  if (!saved || !run || state.status === RoutineStatus.Retired ||
      control.affectedRun !== run.occurrenceId ||
      control.definitionRevision !== saved.definitionRevision ||
      control.scheduleRevision !== saved.scheduleRevision ||
      control.controlRevision !== saved.controlRevision + 1) {
    throw new Error('Invalid routine prohibition');
  }
  return { control, state };
}

/** Compare the active run’s definition with the saved routine. */
function sameFrozenDefinition(state: RoutineState) {
  const run = state.activeRun!;
  const saved = state.definition!;
  return saved.definition.ownerId === run.definition.ownerId &&
    saved.definition.ownerAdmissionId === run.definition.ownerAdmissionId &&
    saved.definitionRevision === run.definitionRevision &&
    saved.scheduleRevision === run.scheduleRevision && saved.controlRevision === run.controlRevision;
}
/** Tie an access pause to the run already claimed at that position. */
export function accessPauseRun(state: RoutineState | undefined, position: number, claimPosition: number)
{
  if (!state?.activeRun || !state.definition || state.status === RoutineStatus.Retired || claimPosition < 1 ||
      position <= claimPosition || position <= (state.activation?.admission.position ?? 0) ||
      !sameFrozenDefinition(state)) {
    throw new Error('Invalid routine removal');
  }
  return state.activeRun;
}
