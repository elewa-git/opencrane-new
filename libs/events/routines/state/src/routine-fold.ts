/** @file Rebuild one routine and its open run from saved events. */
import type { z } from 'zod';
import type { EventEnvelope } from '@opencrane/events-envelope/types';
import { parseEventByType } from '@opencrane/events/parse';
import * as schemas from '@opencrane/events-routines-records';

type DefinitionRecord = z.infer<typeof schemas.routineDefinitionEventSchema>;
type RunRecord = z.infer<typeof schemas.routineDueSchema>;
type FinishedRecord = z.infer<typeof schemas.routineFinishedSchema>;
/** Describe a routine as its saved events leave it. It never permits execution. */
export interface RoutineState {
  /** Identify the installation that owns the routine. */
  readonly silo: string;
  /** Identify the routine whose stream was read. */
  readonly routineId: string;
  /** Say whether the routine is active, paused, retired or awaiting migration. */
  readonly status: 'active' | 'paused' | 'retired' | 'legacy-needs-migration';
  /** Keep the last complete definition, or null for a legacy routine. */
  readonly definition: DefinitionRecord | null;
  /** Keep the run that has no recorded finish. */
  readonly activeRun: RunRecord | null;
  /** Keep the first recorded finish of the latest run. */
  readonly lastRun: FinishedRecord | null;
  /** Keep the admission recorded for the open run. */
  readonly activation: z.infer<typeof schemas.routineActivationSchema> | null;
  /** Record that someone asked for the open run to stop. */
  readonly stopRequested: boolean;
  /** List the accepted events so a repeat changes nothing. */
  readonly appliedEventIds: readonly string[];
  /** Keep saved facts separate from admission. No routine record grants execution permission. */
  readonly executionAvailable: false;
}
/** Apply a complete definition without reviving a retired routine or changing its owner. */
function saveDefinition(state: RoutineState, event: EventEnvelope, hasHistory: boolean)
{
  const definition = schemas.routineDefinitionEventSchema.parse(event.data);
  if (state.status === 'retired' ||
      (state.status === 'legacy-needs-migration' && hasHistory &&
        (event.type !== 'routine.updated' || definition.status !== 'paused'))) {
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
  if (!saved || state.status !== 'active' || run.definitionRevision !== saved.definitionRevision ||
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
  if (!state.definition || state.status === 'retired') {
    return state;
  }
  const control = schemas.routineControlSchema.parse(event.data);
  let status: RoutineState['status'] = 'paused';
  if (event.type === 'routine.resumed') {
    status = 'active';
  }
  if (event.type === 'routine.retired') {
    status = 'retired';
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
  if (event.type === 'routine.run_activation_admitted') {
    const activation = schemas.routineActivationSchema.parse(event.data);
    requireActiveRun(state, activation);
    return { ...state, activation };
  }
  if (event.type === 'routine.run_send_authorised' ||
      event.type === 'routine.run_send_release_authorised') {
    const authorised = schemas.routineSendAuthorisationSchema.parse(event.data);
    requireActiveRun(state, authorised);
    const activation = state.activation;
    // Compare the attempt and budget receipt after checking the active run above.
    if (state.status !== 'active' || state.stopRequested ||
        !activation || activation.senderAttemptId !== authorised.senderAttemptId ||
        activation.admission.eventId !== authorised.admission.eventId ||
        activation.admission.position !== authorised.admission.position) {
      throw new Error('Send authorisation must match the active admission');
    }
    return state;
  }
  if (event.type === 'routine.run_stop_requested') {
    const stop = schemas.routineStopSchema.parse(event.data);
    requireActiveRun(state, stop);
    return { ...state, stopRequested: true };
  }
  if (!state.definition || state.status === 'retired') {
    return state;
  }
  if (event.type === 'routine.reassigned') {
    const reassigned = schemas.routineReassignedSchema.parse(event.data);
    const definition = { ...state.definition, definition: reassigned.definition,
      definitionRevision: reassigned.definitionRevision,
      scheduleRevision: reassigned.scheduleRevision, controlRevision: reassigned.controlRevision,
      next: reassigned.next, status: 'paused' as const };
    return { ...state, definition, status: 'paused' };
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
    case 'routine.created':
    case 'routine.updated':
      return saveDefinition(state, event, hasHistory);
    case 'routine.paused':
    case 'routine.resumed':
    case 'routine.retired':
      return saveControl(state, event);
    case 'routine.due':
      return saveRun(state, event);
    case 'routine.run_finished':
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
    status: 'legacy-needs-migration', definition: null, activeRun: null, lastRun: null,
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
