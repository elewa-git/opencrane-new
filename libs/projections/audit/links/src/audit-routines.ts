/**
 * @file Turn the events of a routine run into one history entry that shows how the run is going.
 *
 * The audit projection saves these details. It shows a run as successful only when its result and
 * cost are both recorded.
 */
import { sha256Hex, sha256HexOfJson } from '@opencrane/events-digest';
import { z } from 'zod';
import { parseEventByType } from '@opencrane/events/parse';
import type { EventEnvelope } from '@opencrane/events-envelope/types';
import type { AuditRecord, AuditRow } from '@opencrane/protocol-record-history/types';

/** List the routine events that say something about a planned run. */
const occurrenceTypes = new Set([
  'routine.due', 'routine.occurrence_skipped', 'routine.occurrences_missed',
  'routine.run_activation_admitted', 'routine.run_send_authorised',
  'routine.run_send_release_authorised', 'routine.run_stop_requested',
  'routine.run_finished',
]);

/**
 * Return the checked details of a planned run. Return nothing for other routine events and for
 * versions whose fields this history cannot read.
 */
export function routineAuditData(event: EventEnvelope): Record<string, unknown> | undefined {
  if (!occurrenceTypes.has(event.type)) return undefined;
  const parsed = parseEventByType(event);
  if (!parsed.success) throw new Error('Invalid routine audit event');
  const data = z.record(z.string(), z.unknown()).parse(parsed.event.data);
  if (data['version'] !== 1) return undefined;
  const routineId = data['routineId'];
  if (typeof routineId !== 'string' || event.subject !== `routine-${routineId}`) {
    throw new Error('Invalid routine audit event');
  }
  return data;
}

/** Give a run a public reference that does not reveal its internal event id. */
export function routineReference(eventId: string): string {
  return sha256Hex(eventId).slice(0, 32);
}

/**
 * Join every event about the same planned run. A group of missed runs has no run id, so its
 * schedule version and dates identify it instead.
 */
export function routineOccurrenceKey(event: EventEnvelope,
  data: Record<string, unknown>): string {
  let occurrenceId = data['occurrenceId'];
  if (event.type === 'routine.occurrences_missed') {
    const missed = z.object({ scheduleRevision: z.int().positive(),
      firstLocalDate: z.iso.date(), lastLocalDate: z.iso.date() }).parse(data);
    occurrenceId = `missed:${missed.scheduleRevision}:` +
      `${missed.firstLocalDate}:${missed.lastLocalDate}`;
  }
  return `routine:${sha256HexOfJson([event.silo, data['routineId'], occurrenceId])}`;
}

/**
 * Start a history row when a run becomes due, is skipped or is missed. Later events join that row.
 */
export function routineIsAnchor(type: string): boolean {
  return type === 'routine.due' || type === 'routine.occurrence_skipped' ||
    type === 'routine.occurrences_missed';
}

/**
 * Name the stage that an event shows. An event that released a message to be sent stays uncertain,
 * because it does not prove that the message arrived.
 */
export function routineMetadata(event: EventEnvelope,
  data: Record<string, unknown>): Partial<AuditRecord> {
  if (event.type === 'routine.due') {
    return { routineState: 'due' };
  }
  if (event.type === 'routine.occurrence_skipped') {
    return { routineState: 'skipped' };
  }
  if (event.type === 'routine.occurrences_missed') {
    return { routineState: 'missed' };
  }
  if (event.type === 'routine.run_activation_admitted') {
    return { routineState: 'admitted' };
  }
  if (event.type === 'routine.run_send_authorised') {
    return { routineState: 'prepared' };
  }
  if (event.type === 'routine.run_stop_requested') {
    return { routineState: 'stop_requested' };
  }
  if (event.type === 'routine.run_finished') {
    return { routineState: 'finished',
      routineFinishOutcome: z.enum(['succeeded', 'failed', 'cancelled', 'interrupted'])
        .parse(data['outcome']),
      routineSettled: data['resultReference'] !== undefined &&
        Number.isSafeInteger(data['settledCents']) };
  }
  return { routineState: 'send_uncertain' };
}

/**
 * Choose the stage and result to show from all the records of a run. Until the run finishes, the
 * furthest stage decides and the outcome stays unknown.
 */
export function routineOutcome(records: AuditRecord[]): {
  state: NonNullable<AuditRecord['routineState']>; outcome: AuditRow['outcome'];
} {
  const start = records[0];
  if (start?.routineState === 'skipped' || start?.routineState === 'missed') {
    return { state: start.routineState, outcome: 'not_dispatched' };
  }
  const finished = records.findLast(record => record.type === 'routine.run_finished');
  if (finished) {
    if (finished.routineFinishOutcome === 'succeeded' && finished.routineSettled === true) {
      return { state: 'finished', outcome: 'success' };
    }
    if (finished.routineFinishOutcome === 'failed') {
      return { state: 'finished', outcome: 'error' };
    }
    return { state: 'finished', outcome: 'unknown' };
  }
  const stopped = records.some(record => record.type === 'routine.run_stop_requested');
  if (stopped) return { state: 'stop_requested', outcome: 'unknown' };
  const sent = records.some(record => record.routineState === 'send_uncertain');
  if (sent) return { state: 'send_uncertain', outcome: 'unknown' };
  const prepared = records.some(record => record.routineState === 'prepared');
  if (prepared) return { state: 'prepared', outcome: 'unknown' };
  const admitted = records.some(record => record.routineState === 'admitted');
  if (admitted) return { state: 'admitted', outcome: 'unknown' };
  return { state: 'due', outcome: 'unknown' };
}
