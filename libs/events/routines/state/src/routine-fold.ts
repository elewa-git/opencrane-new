/** @file Rebuild one routine and its open run from saved events. */
import type { EventEnvelope } from '@opencrane/events-envelope/types';
import { parseEventByType } from '@opencrane/events/parse';
import * as schemas from '@opencrane/events-routines-records';
import { RoutineEventType } from '@opencrane/events-routines-records';

import type { RoutineState } from './models/routine-state.model.ts';
import { RoutineStatus } from './models/routine-state.model.ts';
/** Apply a complete definition without reviving a retired routine or changing its owner. */
function saveDefinition(state: RoutineState, event: EventEnvelope, hasHistory: boolean)
{
  const definition = schemas.routineDefinitionEventSchema.parse(event.data);
  if (state.status === RoutineStatus.Retired ||
      (state.status === RoutineStatus.NeedsMigration && hasHistory &&
        (event.type !== RoutineEventType.Updated || definition.status !== RoutineStatus.Paused))) {
    throw new Error('A retired or legacy routine cannot become active through an edit');
  }
  if (state.definition &&
      state.definition.definition.ownerId !== definition.definition.ownerId) {
    throw new Error('Changing the owner requires reassignment');
  }
  return { ...state, definition, status: definition.status };
}
/** Open a run only when it matches the active saved definition. */
function saveRun(state: RoutineState, event: EventEnvelope): RoutineState
{
  const run = schemas.routineDueSchema.parse(event.data);
  if (state.lastRun?.occurrenceId === run.occurrenceId) {
    return state;
  }
  const saved = state.definition;
  // Restore the schema's field order after reading a definition from JSONB storage.
  const savedDefinition = saved && schemas.routineDefinitionSchema.parse(saved.definition);
  if (!saved || state.status !== RoutineStatus.Active || run.definitionRevision !== saved.definitionRevision ||
      run.scheduleRevision !== saved.scheduleRevision ||
      run.controlRevision !== saved.controlRevision ||
      JSON.stringify(run.definition) !== JSON.stringify(savedDefinition)) {
    throw new Error('A run must use the active saved definition');
  }
  if (state.activeRun) {
    const activeRun = schemas.routineDueSchema.parse(state.activeRun);
    if (JSON.stringify(activeRun) === JSON.stringify(run)) {
      return state;
    }
    throw new Error('A routine already has an active run');
  }
  return { ...state, activeRun: run, activation: null, stopRequested: false };
}
/** Close the open run and keep its first finish. */
function finishRun(state: RoutineState, event: EventEnvelope): RoutineState
{
  const finished = schemas.routineFinishedSchema.parse(event.data);
  if (state.lastRun?.occurrenceId === finished.occurrenceId) {
    return state;
  }
  requireActiveRun(state, finished);
  return { ...state, activeRun: null, activation: null, lastRun: finished };
}
/** Apply a pause, resume or retirement to a defined routine. */
function saveControl(state: RoutineState, event: EventEnvelope): RoutineState
{
  if (!state.definition || state.status === RoutineStatus.Retired) {
    return state;
  }
  const control = schemas.routineControlSchema.parse(event.data);
  let status: RoutineState['status'] = RoutineStatus.Paused;
  if (event.type === RoutineEventType.Resumed) {
    status = RoutineStatus.Active;
  }
  if (event.type === RoutineEventType.Retired) {
    status = RoutineStatus.Retired;
  }
  const definition = { ...state.definition, controlRevision: control.controlRevision,
    next: control.next };
  return { ...state, status, definition };
}
/** Name the run, turn and revisions that a routine record belongs to. */
type RunBinding = Pick<NonNullable<RoutineState['activeRun']>,
  'occurrenceId' | 'rootId' | 'conversationId' | 'messageId' | 'turnId' |
  'definitionRevision' | 'scheduleRevision' | 'controlRevision'>;

/** Refuse a record that names anything other than the open run. */
function requireActiveRun(state: RoutineState, binding: RunBinding)
{
  const run = state.activeRun;
  if (!run || run.occurrenceId !== binding.occurrenceId || run.rootId !== binding.rootId ||
      run.conversationId !== binding.conversationId || run.messageId !== binding.messageId ||
      run.turnId !== binding.turnId || run.definitionRevision !== binding.definitionRevision ||
      run.scheduleRevision !== binding.scheduleRevision ||
      run.controlRevision !== binding.controlRevision) {
    throw new Error('Record must name the saved active run');
  }
}
/** Apply admissions, stops, reassignment and schedule progress. */
function saveOtherFact(state: RoutineState, event: EventEnvelope): RoutineState
{
  if (event.type === RoutineEventType.ActivationAdmitted) {
    const activation = schemas.routineActivationSchema.parse(event.data);
    requireActiveRun(state, activation);
    return { ...state, activation };
  }
  if (event.type === RoutineEventType.SendAuthorised ||
      event.type === RoutineEventType.SendReleaseAuthorised) {
    const authorised = schemas.routineSendAuthorisationSchema.parse(event.data);
    requireActiveRun(state, authorised);
    const activation = state.activation;
    // Compare the attempt and budget receipt after checking the active run above.
    if (state.status !== RoutineStatus.Active || state.stopRequested ||
        !activation || activation.senderAttemptId !== authorised.senderAttemptId ||
        activation.admission.eventId !== authorised.admission.eventId ||
        activation.admission.position !== authorised.admission.position) {
      throw new Error('Send authorisation must match the active admission');
    }
    return state;
  }
  if (event.type === RoutineEventType.StopRequested) {
    const stop = schemas.routineStopSchema.parse(event.data);
    requireActiveRun(state, stop);
    return { ...state, stopRequested: true };
  }
  if (!state.definition || state.status === RoutineStatus.Retired) {
    return state;
  }
  if (event.type === RoutineEventType.Reassigned) {
    const reassigned = schemas.routineReassignedSchema.parse(event.data);
    const definition = { ...state.definition, definition: reassigned.definition,
      definitionRevision: reassigned.definitionRevision,
      scheduleRevision: reassigned.scheduleRevision, controlRevision: reassigned.controlRevision,
      next: reassigned.next, status: RoutineStatus.Paused };
    return { ...state, definition, status: RoutineStatus.Paused };
  }
  const progressSchema = schemas.routineSkippedSchema.or(schemas.routineMissedSchema);
  const progress = progressSchema.parse(event.data);
  const definition = { ...state.definition, cursor: progress.cursor, next: progress.next };
  return { ...state, definition };
}
/** Refuse an event from another routine or installation. */
function requireRoutineStream(previous: RoutineState | undefined,
  event: EventEnvelope, routineId: string)
{
  if (event.subject !== `routine-${routineId}` ||
      (previous && (previous.silo !== event.silo || previous.routineId !== routineId))) {
    throw new Error('Routine history belongs to another stream');
  }
}
/** Send each event to the rule for its type. */
function applyModernEvent(state: RoutineState, event: EventEnvelope,
  hasHistory: boolean): RoutineState
{
  switch (event.type) {
    case RoutineEventType.Created:
    case RoutineEventType.Updated:
      return saveDefinition(state, event, hasHistory);
    case RoutineEventType.Paused:
    case RoutineEventType.Resumed:
    case RoutineEventType.Retired:
      return saveControl(state, event);
    case RoutineEventType.Due:
      return saveRun(state, event);
    case RoutineEventType.Finished:
      return finishRun(state, event);
    default:
      return saveOtherFact(state, event);
  }
}
/** Rebuild routine facts without I/O, clock reads, permissions or execution. */
export function foldRoutine(previous: RoutineState | undefined,
  input: EventEnvelope): RoutineState
{
  const checked = parseEventByType(input);
  if (!checked.success || !input.type.startsWith('routine.')) {
    throw new Error('Invalid routine event');
  }
  const event = checked.event;
  const data = schemas.routineRecordIdentitySchema.parse(event.data);
  requireRoutineStream(previous, event, data.routineId);
  const state: RoutineState = previous ?? { silo: event.silo, routineId: data.routineId,
    status: RoutineStatus.NeedsMigration, definition: null, activeRun: null, lastRun: null,
    activation: null, stopRequested: false, appliedEventIds: [], executionAvailable: false };
  if (!data.version) {
    return state;
  }
  // Keep every modern event id so an older delivery cannot replace newer saved facts.
  if (state.appliedEventIds.includes(event.id)) {
    return state;
  }
  const appliedEventIds = [...state.appliedEventIds, event.id];
  const stateWithEvent = { ...state, appliedEventIds };
  return applyModernEvent(stateWithEvent, event, previous !== undefined);
}
