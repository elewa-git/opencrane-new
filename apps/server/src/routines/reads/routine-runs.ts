/** @file Join projected occurrences with saved event times for a routine’s history. */
import { z } from 'zod';

import { memberAuthorisation } from '@opencrane/authz/members';
import type { StoredEvent } from '@opencrane/event-store/contract';
import { unavailableMemberCheck } from '@opencrane/people/member-permissions';
import { MemberAccessRefused } from '@opencrane/people/member-authority';
import type { GroupOptions } from '@opencrane/tools-accounts/options';
import { conversationListCursor, ConversationListChanged } from '@opencrane/conversations/list-cursor';
import {
  RoutineEventType,
  routineControlSchema,
  routineFinishedSchema,
  routineMissedSchema,
  routineSkippedSchema,
} from '@opencrane/events/routines';

import { pageFields, progressSchema, progressTimeoutMs } from './page-fields.ts';
import { PromiseState, RoutinePermission, evidenceTimeoutMs } from '../choices.ts';

const Occurrence = { Run: 'run', Skipped: 'skipped', Missed: 'missed' } as const;
const routineRunsUnavailable = 'Routine runs unavailable';

/** Validate the page size and optional continuation for one routine’s history. */
export const routineRunsQuery = z.strictObject(pageFields);

const text = z.string();
const identifier = text.min(1);
const terminalReference = text.nullable();
const integer = z.int();
const instant = z.iso.datetime({ offset: true });
const base = z.strictObject({ occurrenceId: identifier, eventId: identifier,
  position: integer.positive(), recordedAt: instant });
const run = base.extend({ kind: z.literal(Occurrence.Run), slot: routineControlSchema.shape.next.unwrap(),
  firedAt: instant, startBy: instant, activatedAt: instant.nullable(),
  stopRequestedAt: instant.nullable(), finishedAt: instant.nullable(),
  outcome: routineFinishedSchema.shape.outcome.nullable() });
const skipped = base.extend({ kind: z.literal(Occurrence.Skipped),
  localDate: z.iso.date(), localTime: z.string(), zone: z.string(),
  reason: routineSkippedSchema.shape.reason });
const missed = base.extend({ kind: z.literal(Occurrence.Missed),
  ...routineMissedSchema.pick({ firstLocalDate: true, lastLocalDate: true,
    count: true, reason: true }).shape });
const rowSchema = z.discriminatedUnion('kind', [run, skipped, missed]);
/** PostgreSQL returns null for JSON fields that belong to another occurrence kind. */
type OccurrenceRow = {
  occurrenceId: string;
  kind: z.infer<typeof rowSchema>['kind'];
  eventId: string;
  position: number | string;
  slot: z.infer<typeof run>['slot'] | null;
  firedAt: string | null;
  startBy: string | null;
  outcome: string | null;
  terminalId: string | null;
  localDate: string | null;
  localTime: string | null;
  zone: string | null;
  reason: string | null;
  firstLocalDate: string | null;
  lastLocalDate: string | null;
  count: string | null;
};

/** Read projection progress only if this routine belongs to the current organisation. */
async function progress(options: GroupOptions, routineId: string, deadline: number)
{
  const result = await options.db.query(`SELECT sequence, generation FROM projection_checkpoints
    JOIN projection_generations USING (name)
    JOIN routines ON silo = $2 AND routine_id = $3 WHERE name = $1`,
  ['routines', options.silo, routineId], { deadline });
  return progressSchema.parse(result.rows[0]);
}
/** Page through occurrence metadata and reject continuations from an earlier rebuild. */
async function loadPage(options: GroupOptions, routineId: string,
  query: z.infer<typeof routineRunsQuery>, secret: string)
{
  const deadline = performance.now() + evidenceTimeoutMs;
  const identity = ['routine-runs', options.silo, routineId];
  const cursor = conversationListCursor(secret, identity, query.continuation);
  const before = await progress(options, routineId, deadline);
  let after = 0;
  if (query.continuation !== undefined) {
    if (cursor.before[0] !== before.generation)
      throw new ConversationListChanged();
    after = cursor.before[1];
  }
  // Select only metadata, including from JSON. Never load frozen definitions or private links.
  const result = await options.db.query<OccurrenceRow>(`SELECT occurrence_id AS "occurrenceId", kind,
    event_id AS "eventId", position, data #> '{due,slot}' AS slot,
    data #>> '{due,firedAt}' AS "firedAt", data #>> '{due,startBy}' AS "startBy",
    data #>> '{terminal,outcome}' AS outcome,
    data #>> '{terminalReference,eventId}' AS "terminalId",
    data ->> 'localDate' AS "localDate", data ->> 'localTime' AS "localTime",
    data ->> 'zone' AS zone, data ->> 'reason' AS reason,
    data ->> 'firstLocalDate' AS "firstLocalDate", data ->> 'lastLocalDate' AS "lastLocalDate",
    data ->> 'count' AS count
    FROM routine_occurrences WHERE silo = $1 AND routine_id = $2 AND position > $3
    ORDER BY position LIMIT $4`, [options.silo, routineId, after, query.limit + 1], { deadline });
  return { records: result.rows, ...before, cursor };
}

type Dates = { activatedAt: string | null; stopRequestedAt: string | null };
/** Collect event times and the first activation and stop before each run finished. */
function historyDates(history: StoredEvent[])
{
  const times = new Map<string, string>();
  const dates = new Map<string, Dates>();
  const ended = new Set<string>();
  const identity = z.object({ occurrenceId: text.optional() });
  for (const { event } of history) {
    if (!times.has(event.id))
      times.set(event.id, event.time);
    const { occurrenceId } = identity.parse(event.data);
    if (!occurrenceId || ended.has(occurrenceId))
      continue;
    const saved = dates.get(occurrenceId) ?? { activatedAt: null, stopRequestedAt: null };
    if (event.type === RoutineEventType.ActivationAdmitted)
      saved.activatedAt ??= event.time;
    if (event.type === RoutineEventType.StopRequested)
      saved.stopRequestedAt ??= event.time;
    if (event.type === RoutineEventType.Finished)
      ended.add(occurrenceId);
    dates.set(occurrenceId, saved);
  }
  return { times, dates };
}
/** Check each run, missed period or skipped slot against its public response format. */
function metadata(record: OccurrenceRow, history: ReturnType<typeof historyDates>)
{
  const eventId = text.parse(record['eventId']);
  const occurrenceId = text.parse(record['occurrenceId']);
  const common = { occurrenceId, eventId, position: Number(record['position']),
    recordedAt: history.times.get(eventId) };
  if (record['kind'] === Occurrence.Run) {
    const dates = history.dates.get(occurrenceId);
    const terminalId = terminalReference.parse(record['terminalId']);
    let finishedAt: string | null | undefined = null;
    if (terminalId !== null)
      finishedAt = history.times.get(terminalId);
    return rowSchema.parse({ ...common, kind: Occurrence.Run, slot: record['slot'],
      firedAt: record['firedAt'], startBy: record['startBy'],
      activatedAt: dates?.activatedAt ?? null, stopRequestedAt: dates?.stopRequestedAt ?? null,
      finishedAt, outcome: record['outcome'] });
  }
  if (record['kind'] === Occurrence.Skipped) {
    return rowSchema.parse({ ...common, kind: Occurrence.Skipped, localDate: record['localDate'],
      localTime: record['localTime'], zone: record['zone'], reason: record['reason'] });
  }
  return rowSchema.parse({ ...common, kind: record['kind'], firstLocalDate: record['firstLocalDate'],
    lastLocalDate: record['lastLocalDate'], count: Number(record['count']), reason: record['reason'] });
}

/** Check current access and projection progress before returning one page of history. */
export async function readRoutineRuns(options: GroupOptions, memberId: string, routineId: string,
  query: z.infer<typeof routineRunsQuery>, secret: string)
{
  const loading = loadPage(options, routineId, query, secret);
  const [loaded] = await Promise.allSettled([loading]);
  let verified: PromiseSettledResult<Awaited<ReturnType<typeof loadPage>>> | undefined;
  /** Reject a page from a rebuilt projection or one that has fallen behind the routine. */
  async function verifyPage(position: number)
  {
    if (loaded.status === PromiseState.Rejected)
      throw loaded.reason;
    const current = await progress(options, routineId, performance.now() + progressTimeoutMs);
    const page = loaded.value;
    if (current.generation !== page.generation)
      throw new ConversationListChanged();
    if (position === 0 || page.sequence < position)
      throw new Error(routineRunsUnavailable);
    return page;
  }
  // Finish all page checks before the access helper reads current membership and ownership.
  /** Include any changes in ownership made during the final projection check. */
  async function* readStream(subject: string, from?: number, deadline?: number)
  {
    let position = 0;
    for await (const row of options.store.readStream(subject, from, deadline)) {
      position = row.sequence;
      yield row;
    }
    if (subject !== `routine-${routineId}`)
      return;
    [verified] = await Promise.allSettled([verifyPage(position)]);
    // Include ownership changes saved while the final database check was waiting.
    for await (const row of options.store.readStream(subject, position + 1, deadline)) {
      position = row.sequence;
      yield row;
    }
    if (verified.status === PromiseState.Fulfilled && verified.value.sequence < position) {
      verified = { status: PromiseState.Rejected, reason: new Error(routineRunsUnavailable) };
    }
  }
  const history = { readStream };
  const auth = memberAuthorisation(options.binding, history);
  const saved = await auth.loadRoutineAccess(memberId, routineId);
  const permission = await saved.check(RoutinePermission.ReadMetadata);
  if (permission.status === unavailableMemberCheck)
    throw new Error(routineRunsUnavailable);
  if (!permission.allowed)
    throw new MemberAccessRefused('Routine runs refused');
  if (!verified)
    throw new Error(routineRunsUnavailable);
  if (verified.status === PromiseState.Rejected)
    throw verified.reason;
  const page = verified.value;
  const dates = historyDates(saved.rows);
  const records = page.records.slice(0, query.limit);
  /** Use the dates from this routine’s saved history for each projected row. */
  function select(record: OccurrenceRow)
  {
    return metadata(record, dates);
  }
  const rows = records.map(select);
  let next: string | null = null;
  if (page.records.length > query.limit) {
    next = page.cursor.next([page.generation, rows.at(-1)!.position]);
  }
  return { rows, next, sequence: page.sequence, generation: page.generation,
    executionAvailable: false as const };
}
