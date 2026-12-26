/** @file Pause a routine after the deactivation of its assistant. */
import { serverEvent } from '@opencrane/event-store/server-event';
import { sha256Hex } from '@opencrane/events/digest';
import { recordIdSchema } from '@opencrane/events-fields/ids';
import { isDeepStrictEqual } from 'node:util';
import { z } from 'zod';
import { foldRoutineHistory } from '@opencrane/authz/routines';
import { ownershipWriteAccess } from '@opencrane/authz/checks/authority';
import type { EventStore } from '@opencrane/event-store/jetstream';
import type { StoredEvent } from '@opencrane/event-store/contract';
import { routineControlSchema } from '@opencrane/events/routines';
import type { RoutineState } from '@opencrane/events/routine-fold';
import type { EventEnvelope } from '@opencrane/events-envelope/types';
import { readRoutineDeactivation } from '@opencrane/models/root-stop-evidence';
import { history } from '@opencrane/event-store/event-history';

const id = recordIdSchema;
const revision = z.int().positive();
const inputSchema = z.strictObject({ routineId: id, occurrenceId: id,
  expectedPosition: z.int().nonnegative(), expectedDefinitionRevision: revision,
  expectedScheduleRevision: revision, expectedControlRevision: revision,
  cause: z.strictObject({ eventId: z.string().min(1).max(300), position: revision }) });
type Input = z.infer<typeof inputSchema>;

/** Bind the access change to the expected routine, revisions and active run. */
function pauseData(state: RoutineState | undefined, input: Input, position: number) {
  const saved = state?.definition;
  if (!saved || state.activeRun?.occurrenceId !== input.occurrenceId ||
      position !== input.expectedPosition ||
      saved.definitionRevision !== input.expectedDefinitionRevision ||
      saved.scheduleRevision !== input.expectedScheduleRevision ||
      saved.controlRevision !== input.expectedControlRevision) {
    throw new Error('Changed routine');
  }
  const data = { version: 1, routineId: input.routineId,
    definitionRevision: saved.definitionRevision, scheduleRevision: saved.scheduleRevision,
    controlRevision: saved.controlRevision + 1, actorId: 'opencrane-server', source: 'access',
    reason: 'assistant_inactive', affectedRun: input.occurrenceId, next: saved.next, cause: input.cause };
  return routineControlSchema.parse(data);
}
/** Confirm that the stored pause records this same loss of access. */
function receipt(row: StoredEvent, event: EventEnvelope) {
  if (row.event.type !== event.type || row.event.commandId !== event.commandId ||
      row.event.subject !== event.subject || row.event.silo !== event.silo ||
      !isDeepStrictEqual(row.event.principal, event.principal) ||
      !isDeepStrictEqual(row.event.data, event.data)) {
    throw new Error('Changed pause');
  }
  return { status: 'confirmed' as const, eventId: row.event.id, position: row.sequence };
}

/** Save prohibition only. Apply budget Stop and connected interruption separately. */
export async function pauseRoutineAfterDeactivation(store: EventStore, silo: string, raw: unknown) {
  try {
    const input = inputSchema.parse(raw);
    const identity = [silo, input.routineId, input.occurrenceId, input.cause];
    const identityText = JSON.stringify(identity);
    const commandId = `routine-assistant:${sha256Hex(identityText)}`;
    const subject = `routine-${input.routineId}`;
    const rows = await history(store, subject, silo, performance.now() + 10_000);
    let state: RoutineState | undefined;
    let position = 0;
    let claimPosition = 0;
    let previous: StoredEvent | undefined;
    const completed = new Map<string, NonNullable<RoutineState['activeRun']>>();
    for (const row of rows) {
      if (row.event.commandId === commandId) {
        previous = row;
        break;
      }
      state = foldRoutineHistory(state, row.event, completed);
      position = row.sequence;
      if (row.event.type === 'routine.due') {
        claimPosition = row.sequence;
      }
    }
    const data = pauseData(state, input, position);
    // Finish routine history before reading the small assistant stream and starting the write limit.
    const positions = await readRoutineDeactivation(store, state, input.cause, claimPosition,
      performance.now() + 10_000);
    const event: EventEnvelope = serverEvent({ commandId, type: 'routine.paused',
      silo, subject, principal: { kind: 'system', id: 'opencrane-server' },
      data });
    if (previous) {
      return receipt(previous, event);
    }
    const access = await ownershipWriteAccess(store, positions);
    const change = { event, expectedSequence: position,
      deadline: access.deadline, historyChecked: true as const, checkAccess: access };
    const result = await store.append(change);
    if (result.status !== 'appended') {
      throw new Error('Pause not saved');
    }
    const row = await store.readEvent(result.sequence, performance.now() + 10_000);
    return receipt(row, event);
  } catch {
    throw new Error('Routine assistant pause refused');
  }
}
