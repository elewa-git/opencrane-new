/** @file Check the current access and saved schedule before claiming one due time. */
import { serverEvent } from '@opencrane/event-store-commands/server-event';
import { recordIdPattern } from '@opencrane/events-fields/ids';
import { isDeepStrictEqual } from 'node:util';
import { foldRoutineHistory } from '@opencrane/authz/routine-history';
import { memberAuthorisation } from '@opencrane/authz/members';
import type { Binding } from '@opencrane/authz/client';
import { ownershipWriteAccess } from '@opencrane/authz-checks/authority';
import type { EventStore } from '@opencrane/event-store/jetstream';
import type { StoredEvent } from '@opencrane/event-store/contract';
import { foldRoutine } from '@opencrane/events-routines-state';
import type { RoutineState } from '@opencrane/events-routines-state/models/routine-state';
import { routineRecordIdentitySchema } from '@opencrane/events-routines-records';
import type { EventEnvelope } from '@opencrane/events-envelope/types';
import { calculateRoutineOccurrence } from '@opencrane/events-routines-schedule';

type Run = NonNullable<RoutineState['activeRun']>;
interface Input {
  routineId: string;
  expectedPosition: number;
  localDate: string;
  definitionRevision: number;
  scheduleRevision: number;
  controlRevision: number;
}
interface Worker {
  silo: string;
  binding: Binding;
  // Supply this from the trusted worker, never from a request or saved due record.
  checkCurrent: (deadline: number) => Promise<boolean>;
  signal: AbortSignal;
  now?: () => number;
}
class DueRefused extends Error {
  /** Give every refusal the same wording so it reveals no private cause. */
  constructor() {
    super('Routine due refused');
  }
}
/** Accept only the six expected fields with valid ids, dates and revisions. */
function requireInput(input: Input) {
  const names = ['routineId', 'expectedPosition', 'localDate', 'definitionRevision',
    'scheduleRevision', 'controlRevision'];
  for (const name of Object.keys(input)) {
    if (!names.includes(name)) {
      throw new DueRefused();
    }
  }
  const revisions = [input.expectedPosition, input.definitionRevision,
    input.scheduleRevision, input.controlRevision];
  for (const revision of revisions) {
    if (!Number.isSafeInteger(revision) || revision < 1) {
      throw new DueRefused();
    }
  }
  if (typeof input.routineId !== 'string' || !recordIdPattern.test(input.routineId) ||
      typeof input.localDate !== 'string' || !/^\d{4}-\d{2}-\d{2}$/u.test(input.localDate)) {
    throw new DueRefused();
  }
}
/** Stop as soon as the worker has been asked to shut down. */
function requireActive(worker: Worker) {
  if (worker.signal.aborted) {
    throw new DueRefused();
  }
}
/** Read the routine from its creation and refuse records from another silo. */
async function loadHistory(store: EventStore, worker: Worker, input: Input) {
  const rows: StoredEvent[] = [];
  let state: RoutineState | undefined;
  const completedRuns = new Map<string, Run>();
  const deadline = performance.now() + 10_000;
  for await (const row of store.readStream(`routine-${input.routineId}`, 1, deadline)) {
    requireActive(worker);
    const identity = routineRecordIdentitySchema.parse(row.event.data);
    if (row.event.silo !== worker.silo || identity.version !== 1 ||
        (rows.length === 0 && row.event.type !== 'routine.created')) {
      throw new DueRefused();
    }
    state = foldRoutineHistory(state, row.event, completedRuns);
    rows.push(row);
  }
  requireActive(worker);
  if (performance.now() >= deadline) {
    throw new DueRefused();
  }
  return { rows, state };
}
/** Load the owner's access and require it to cover the same routine history. */
async function loadClaimAccess(store: EventStore, worker: Worker, input: Input) {
  try {
    if (worker.binding.silo !== worker.silo) {
      throw new DueRefused();
    }
    const history = await loadHistory(store, worker, input);
    requireActive(worker);
    const ownerId = history.state?.definition?.definition.ownerId;
    if (!ownerId) {
      throw new DueRefused();
    }
    const auth = memberAuthorisation(worker.binding, store);
    const access = await auth.loadRoutineAccess(ownerId, input.routineId);
    requireActive(worker);
    if (access.rows.at(-1)?.sequence !== history.rows.at(-1)?.sequence) {
      throw new DueRefused();
    }
    return { ...history, access };
  } catch {
    // Keep missing access and incomplete history indistinguishable to this internal caller.
    throw new DueRefused();
  }
}
/** Confirm that this worker still leads before the deadline. */
async function requireWorker(worker: Worker, deadline: number) {
  requireActive(worker);
  if (!(await worker.checkCurrent(deadline)) || performance.now() >= deadline) {
    throw new DueRefused();
  }
  requireActive(worker);
}
/** Require the routine's owner to keep permission to manage it. */
async function requireOwner(access: Awaited<ReturnType<typeof loadClaimAccess>>['access'],
  worker: Worker) {
  if (!(await access.check('manage')).allowed) {
    throw new DueRefused();
  }
  requireActive(worker);
}
/** Watch the owner's membership so a change before the write refuses it. */
async function claimWriteAccess(store: EventStore,
  access: Awaited<ReturnType<typeof loadClaimAccess>>['access'], worker: Worker) {
  try {
    const fresh = await ownershipWriteAccess(store, access.positions);
    requireActive(worker);
    await requireOwner(access, worker);
    return fresh;
  } catch {
    throw new DueRefused();
  }
}
/** Freeze the run from the reviewed revisions and the next saved slot. */
function dueData(state: RoutineState | undefined, input: Input, firedAt: string): Run {
  const saved = state?.definition;
  const slot = saved?.next;
  if (!saved || !slot || state.status !== 'active' || state.activeRun ||
      saved.definitionRevision !== input.definitionRevision ||
      saved.scheduleRevision !== input.scheduleRevision ||
      saved.controlRevision !== input.controlRevision || slot.localDate !== input.localDate ||
      Date.parse(slot.at) <= Date.parse(saved.effectiveAt) ||
      (saved.cursor && saved.cursor.localDate >= slot.localDate)) {
    throw new DueRefused();
  }
  const calculation = { silo: state.silo, routineId: input.routineId,
    scheduleRevision: saved.scheduleRevision, schedule: saved.definition.schedule,
    localDate: slot.localDate };
  const occurrence = calculateRoutineOccurrence(calculation);
  const occurrenceId = occurrence.occurrenceId;
  const startBy = new Date(Date.parse(firedAt) + 60_000).toISOString();
  return { version: 1, routineId: input.routineId,
    definitionRevision: saved.definitionRevision, scheduleRevision: saved.scheduleRevision,
    controlRevision: saved.controlRevision, occurrenceId,
    conversationId: `routine-session-${occurrenceId}`, messageId: `routine-input-${occurrenceId}`,
    turnId: `routine-turn-${occurrenceId}`, rootId: `routine-root-${occurrenceId}`,
    source: 'scheduled', definition: saved.definition, slot, firedAt, startBy };
}
/** Require the saved slot to match the schedule and be at most a minute old. */
function requireSlot(silo: string, run: Run, now: number) {
  const calculation = { silo, routineId: run.routineId, scheduleRevision: run.scheduleRevision,
    schedule: run.definition.schedule, localDate: run.slot.localDate };
  const occurrence = calculateRoutineOccurrence(calculation);
  const lateness = now - Date.parse(run.slot.at);
  if (occurrence.status !== 'scheduled' || occurrence.at !== new Date(run.slot.at).toISOString() ||
      occurrence.offsetMinutes !== run.slot.offsetMinutes ||
      occurrence.localTime !== run.slot.localTime || occurrence.zone !== run.slot.zone ||
      !Number.isFinite(lateness) || lateness < 0 || lateness > 60_000) {
    throw new DueRefused();
  }
}
/** Derive the event id from the occurrence so a retry cannot claim it twice. */
function envelope(silo: string, data: Run): EventEnvelope {
  const id = `routine-due-${data.occurrenceId}`;
  return serverEvent({ id, commandId: id, silo, type: 'routine.due',
    subject: `routine-${data.routineId}`, time: data.firedAt,
    principal: { kind: 'system', id: 'opencrane-server' }, data });
}
/** Return the saved ids without granting permission to start the work. */
function receipt(row: StoredEvent, run: Run) {
  return { status: 'confirmed' as const, eventId: row.event.id, position: row.sequence,
    occurrenceId: run.occurrenceId, conversationId: run.conversationId,
    messageId: run.messageId, turnId: run.turnId, rootId: run.rootId,
    firedAt: run.firedAt, startBy: run.startBy, executionAvailable: false as const };
}
/** Rebuild the expected record and compare all of it before returning a retry. */
function savedReceipt(row: StoredEvent, state: RoutineState | undefined, input: Input) {
  const folded = foldRoutine(state, row.event);
  const run = folded.activeRun;
  if (!run) {
    throw new DueRefused();
  }
  const expected = dueData(state, input, run.firedAt);
  // Compare the full frozen record, including ids and expiry, before returning a retry.
  if (!isDeepStrictEqual(row.event, envelope(row.event.silo, expected))) {
    throw new DueRefused();
  }
  const lateness = Date.parse(run.firedAt) - Date.parse(run.slot.at);
  if (lateness < 0 || lateness > 60_000) {
    throw new DueRefused();
  }
  return receipt(row, run);
}
/** Find the record saved from this position so a retry returns the same result. */
function previousReceipt(rows: StoredEvent[], input: Input) {
  let state: RoutineState | undefined;
  const completedRuns = new Map<string, Run>();
  let position = 0;
  for (const row of rows) {
    if (position === input.expectedPosition && row.event.type === 'routine.due') {
      return savedReceipt(row, state, input);
    }
    state = foldRoutineHistory(state, row.event, completedRuns);
    position = row.sequence;
  }
  return undefined;
}

/** Return the saved position and keep a refusal separate from a store failure. */
function appendedPosition(result: Awaited<ReturnType<EventStore['append']>>) {
  if (result.status === 'conflict' || result.status === 'rejected') {
    throw new DueRefused();
  }
  if (result.status === 'appended') {
    return result.sequence;
  }
  if (result.cause instanceof DueRefused) {
    throw result.cause;
  }
  throw new Error('Append unavailable');
}

/** Claim one saved slot. A confirmed record never grants permission to start work. */
export async function claimRoutineDue(store: EventStore, worker: Worker, input: Input) {
  try {
    requireInput(input);
    requireActive(worker);
    const saved = await loadClaimAccess(store, worker, input);
    requireActive(worker);
    const previous = previousReceipt(saved.rows, input);
    if (previous) {
      await requireOwner(saved.access, worker);
      await requireWorker(worker, performance.now() + 2000);
      return previous;
    }
    if (saved.rows.at(-1)?.sequence !== input.expectedPosition) {
      throw new DueRefused();
    }
    const now = worker.now ?? Date.now;
    const run = dueData(saved.state, input, new Date(now()).toISOString());
    requireSlot(worker.silo, run, now());
    const event = envelope(worker.silo, run);
    for (const row of saved.rows) {
      // Keep a consumed slot closed even after later controls or completed runs.
      const data = row.event.data;
      if (row.event.type === 'routine.due' && typeof data === 'object' && data !== null &&
          Reflect.get(data, 'occurrenceId') === run.occurrenceId) {
        throw new DueRefused();
      }
    }
    foldRoutine(saved.state, event);
    // Finish routine history before watching only the small membership access streams.
    const fresh = await claimWriteAccess(store, saved.access, worker);
    const deadline = fresh.deadline;
    /** Repeat the worker, owner and time checks immediately before saving. */
    async function checkAccess() {
      await requireWorker(worker, deadline);
      try {
        await fresh();
      } catch {
        throw new DueRefused();
      }
      requireActive(worker);
      requireSlot(worker.silo, run, now());
    }
    await checkAccess();
    requireActive(worker);
    const change = { event, expectedSequence: input.expectedPosition,
      historyChecked: true as const, deadline, checkAccess, signal: worker.signal };
    // Keep cancellation effective through the store's final awaited access check.
    const result = await store.append(change);
    requireActive(worker);
    const position = appendedPosition(result);
    const row = await store.readEvent(position, performance.now() + 10_000);
    requireActive(worker);
    const confirmed = savedReceipt(row, saved.state, input);
    // Recheck access even when the store recovered an already saved event.
    await requireOwner(saved.access, worker);
    await checkAccess();
    return confirmed;
  } catch (error) {
    if (error instanceof DueRefused) {
      throw error;
    }
    // eslint-disable-next-line preserve-caught-error -- Do not expose private service details.
    throw new Error('Routine due unavailable');
  }
}
