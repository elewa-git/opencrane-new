/** @file Keep the routine and occurrence tables in step with saved events. */
import { isDeepStrictEqual } from 'node:util';
import { foldRoutine } from '@opencrane/events-routines-state';
import type { RoutineState } from '@opencrane/events-routines-state/models/routine-state';
import { routineRecordIdentitySchema, routineMissedSchema } from '@opencrane/events-routines-records';
import { parseEventByType } from '@opencrane/events/parse';
import type { EventEnvelope } from '@opencrane/events-envelope/types';
import type { Query } from '@opencrane/projections/db';
import type { Projection } from '@opencrane/projections/models/projection';

/** Describe a saved run with its admission, stop request and first finish. */
type Occurrence = {
  due: NonNullable<RoutineState['activeRun']>;
  activation: RoutineState['activation'];
  terminal: RoutineState['lastRun'];
  stopRequested: boolean;
  terminalReference: { eventId: string; position: number } | null;
};

/** Create the tables and add any index missing from an older installation. */
async function create(db: Query): Promise<void> {
  await db.query(`CREATE TABLE IF NOT EXISTS routines (
    silo TEXT NOT NULL, routine_id TEXT NOT NULL, state JSONB NOT NULL,
    event_id TEXT NOT NULL, position BIGINT NOT NULL, PRIMARY KEY (silo, routine_id))`);
  // Leave older rows at zero until replay recovers their original event positions.
  await db.query(`ALTER TABLE routines
    ADD COLUMN IF NOT EXISTS created_position BIGINT NOT NULL DEFAULT 0`);
  await db.query(`CREATE INDEX IF NOT EXISTS routines_silo_created_position
    ON routines (silo, created_position)`);
  await db.query(`CREATE INDEX IF NOT EXISTS routines_owner_position
    ON routines (silo, (state #>> '{definition,definition,ownerId}'), position)`);
  await db.query(`CREATE INDEX IF NOT EXISTS routines_silo_position
    ON routines (silo, position)`);
  await db.query(`CREATE TABLE IF NOT EXISTS routine_occurrences (
    silo TEXT NOT NULL, routine_id TEXT NOT NULL, occurrence_id TEXT NOT NULL,
    kind TEXT NOT NULL, data JSONB NOT NULL, event_id TEXT NOT NULL, position BIGINT NOT NULL,
    PRIMARY KEY (silo, routine_id, occurrence_id))`);
  await db.query(`CREATE INDEX IF NOT EXISTS routine_occurrences_position
    ON routine_occurrences (silo, routine_id, position)`);
}
/** Remove both tables before a rebuild. */
async function drop(db: Query): Promise<void> {
  await db.query('DROP TABLE IF EXISTS routine_occurrences, routines');
}

/** Apply one routine event unless its position was already saved. */
async function apply(db: Query, input: EventEnvelope, position: number): Promise<void> {
  if (!input.type.startsWith('routine.')) return;
  const parsed = parseEventByType(input);
  if (!parsed.success) throw new Error('Invalid routine event');
  const event = parsed.event;
  // Read only identity fields here. The event parser checks the full modern or legacy record.
  const identity = routineRecordIdentitySchema.parse(event.data);
  const saved = await db.query<{ state: RoutineState; position: string }>(
    'SELECT state, position FROM routines WHERE silo = $1 AND routine_id = $2',
    [event.silo, identity.routineId]);
  const previous = saved.rows[0];
  if (event.subject !== `routine-${identity.routineId}`) {
    throw new Error('Routine history belongs to another stream');
  }
  if (previous && position <= Number(previous.position)) return;
  const state = previous?.state;
  if (state?.appliedEventIds.includes(event.id)) return;
  const occurrenceId = occurrenceIdentifier(event);
  if (identity.version && occurrenceId) {
    const handled = await applyExistingOccurrence(db, event, state, identity.routineId,
      occurrenceId, position);
    if (handled) return;
  }
  const next = foldRoutine(state, event);
  if (identity.version) await saveNewOccurrence(db, event, next, occurrenceId, position);
  await saveState(db, next, event, position);
}

/** Find the run, skipped date or missed range that an event names. */
function occurrenceIdentifier(event: EventEnvelope): string | undefined {
  if (event.type === 'routine.occurrences_missed') {
    const range = routineMissedSchema.parse(event.data);
    return `missed:${range.scheduleRevision}:${range.firstLocalDate}:${range.lastLocalDate}`;
  }
  if (!event.data || typeof event.data !== 'object') return undefined;
  const value: unknown = Reflect.get(event.data, 'occurrenceId');
  if (typeof value === 'string') return value;
  return undefined;
}
/** Update a known occurrence or refuse a conflicting record. */
async function applyExistingOccurrence(db: Query, event: EventEnvelope,
  state: RoutineState | undefined, routineId: string, occurrenceId: string, position: number) {
  const existing = await db.query<{ kind: string; data: Occurrence }>(
    `SELECT kind, data FROM routine_occurrences
      WHERE silo = $1 AND routine_id = $2 AND occurrence_id = $3`,
    [event.silo, routineId, occurrenceId]);
  const occurrence = existing.rows[0];
  if (!occurrence) return false;
  if (occurrence.kind === 'run' && state) {
    const handled = await updateRun(db, state, occurrence.data, event, position);
    if (handled) return true;
  }
  if (!isDeepStrictEqual(occurrence.data, event.data)) {
    throw new Error('Occurrence identity already belongs to another record');
  }
  return true;
}
/** Save a new run, skipped date or missed range. */
async function saveNewOccurrence(db: Query, event: EventEnvelope, state: RoutineState,
  occurrenceId: string | undefined, position: number): Promise<void> {
  if (event.type === 'routine.due' && state.activeRun) {
    const occurrence: Occurrence = { due: state.activeRun, activation: null,
      terminal: null, stopRequested: false, terminalReference: null };
    await insertOccurrence(db, event, state.routineId, state.activeRun.occurrenceId,
      'run', occurrence, position);
  }
  if (event.type === 'routine.occurrence_skipped' || event.type === 'routine.occurrences_missed') {
    let kind = 'skipped';
    if (event.type === 'routine.occurrences_missed') kind = 'missed';
    // Keep each saved range as one record, regardless of its missed-slot count.
    await insertOccurrence(db, event, state.routineId, occurrenceId!, kind, event.data, position);
  }
}

/** Match a later record to the original run and update that run. */
async function updateRun(db: Query, state: RoutineState, saved: Occurrence,
  event: EventEnvelope, position: number): Promise<boolean> {
  if (event.type === 'routine.due') {
    if (!isDeepStrictEqual(saved.due, event.data)) {
      throw new Error('Occurrence binding differs from the saved run');
    }
    return true;
  }
  const runEvents = ['routine.run_activation_admitted', 'routine.run_send_authorised',
    'routine.run_send_release_authorised', 'routine.run_stop_requested', 'routine.run_finished'];
  if (!runEvents.includes(event.type)) return false;
  // Check late records against the original run, even after another run has finished.
  const original: RoutineState = { ...state, activeRun: saved.due, lastRun: null,
    activation: saved.activation, stopRequested: saved.stopRequested, appliedEventIds: [] };
  const checked = foldRoutine(original, event);
  if (event.type === 'routine.run_activation_admitted' && saved.activation
      && !isDeepStrictEqual(saved.activation, event.data)) {
    throw new Error('Activation differs from the saved sender attempt');
  }
  if (saved.terminal) {
    if (event.type === 'routine.run_send_authorised' ||
        event.type === 'routine.run_send_release_authorised') {
      throw new Error('Finished routine cannot authorise a send');
    }
    return true;
  }
  const next = foldRoutine(state, event);
  let terminalReference = saved.terminalReference;
  if (checked.lastRun) terminalReference = { eventId: event.id, position };
  const occurrence: Occurrence = { due: saved.due,
    activation: checked.activation ?? saved.activation,
    terminal: checked.lastRun, stopRequested: checked.stopRequested, terminalReference };
  await db.query(`UPDATE routine_occurrences SET data = $4
    WHERE silo = $1 AND routine_id = $2 AND occurrence_id = $3`,
  [state.silo, state.routineId, saved.due.occurrenceId, JSON.stringify(occurrence)]);
  await saveState(db, next, event, position);
  return true;
}

/** Insert an occurrence once. */
async function insertOccurrence(db: Query, event: EventEnvelope, routineId: string,
  occurrenceId: string, kind: string, data: unknown, position: number): Promise<void> {
  await db.query(`INSERT INTO routine_occurrences VALUES ($1,$2,$3,$4,$5,$6,$7)
    ON CONFLICT DO NOTHING`,
  [event.silo, routineId, occurrenceId, kind, JSON.stringify(data), event.id, position]);
}
/** Save the rebuilt routine and keep its original event position. */
async function saveState(db: Query, state: RoutineState,
  event: EventEnvelope, position: number): Promise<void> {
  await db.query(`INSERT INTO routines
    (silo, routine_id, state, event_id, position, created_position) VALUES ($1,$2,$3,$4,$5,$5)
    ON CONFLICT (silo, routine_id) DO UPDATE
    SET state = EXCLUDED.state, event_id = EXCLUDED.event_id, position = EXCLUDED.position`,
  [state.silo, state.routineId, JSON.stringify(state), event.id, position]);
}

/** Register the routine tables with the projection runner. */
export const routines: Projection = { name: 'routines', create, drop, apply };

/** Read references in original event order so later additions follow the saved cursor. */
export async function routineCandidatePage(db: Query, silo: string, afterCreatedPosition: number,
  minimumPosition: number, deadline: number) {
  const options = { deadline };
  const checkpoint = await db.query<{ sequence: string; generation: string }>(
    `SELECT sequence, generation FROM projection_checkpoints
      JOIN projection_generations USING (name) WHERE name = 'routines'`, [], options);
  const position = Number(checkpoint.rows[0]?.sequence);
  const generation = Number(checkpoint.rows[0]?.generation);
  if (!Number.isSafeInteger(afterCreatedPosition) || afterCreatedPosition < 0 ||
      !Number.isSafeInteger(position) || position < minimumPosition ||
      !Number.isSafeInteger(generation) || generation < 0) {
    throw new Error('Routine projection unavailable');
  }
  const older = await db.query<{ routine_id: string }>(
    `SELECT routine_id FROM routines WHERE silo = $1 AND created_position = 0 LIMIT 1`,
    [silo], options);
  if (older.rows.length > 0) {
    throw new Error('Routine projection needs replay');
  }
  const result = await db.query<{
    routine_id: string; position: string; created_position: string;
  }>(
    `SELECT routine_id, position, created_position FROM routines
      WHERE silo = $1 AND created_position > $2 ORDER BY created_position LIMIT 50`,
    [silo, afterCreatedPosition], options);
  return { rows: result.rows, generation };
}
