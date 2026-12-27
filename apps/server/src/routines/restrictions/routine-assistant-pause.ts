/** @file Pause a routine after the deactivation of its assistant. */
import { isDeepStrictEqual } from 'node:util';

import type { z } from 'zod';

import { serverEvent } from '@opencrane/event-store-commands/server-event';
import { sha256Hex } from '@opencrane/events-digest';
import { foldRoutineHistory } from '@opencrane/authz/routine-history';
import { ownershipWriteAccess } from '@opencrane/authz-checks/authority';
import type { EventStore } from '@opencrane/event-store/jetstream';
import type { StoredEvent } from '@opencrane/event-store/contract';
import type { RoutineState } from '@opencrane/events-routines-state/models/routine-state';
import type { EventEnvelope } from '@opencrane/events-envelope/types';
import { readRoutineDeactivation } from '@opencrane/budgets-stop-evidence';
import { history } from '@opencrane/event-store/event-history';
import { EventSource, PrincipalKind } from '@opencrane/events-envelope';
import { RoutineEventType, routineControlSchema } from '@opencrane/events-routines-records';
import { AppendStatus } from '@opencrane/event-store-receipts';

import { restrictRoutineInput } from '../command-inputs.ts';
import { RoutineReason, RoutineReply, RoutineSource, evidenceTimeoutMs } from '../choices.ts';

type Input = z.infer<typeof restrictRoutineInput>;

/** Bind the access change to the expected routine, revisions and active run. */
function pauseData(state: RoutineState | undefined, input: Input, position: number)
{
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
    controlRevision: saved.controlRevision + 1, actorId: EventSource.Server, source: RoutineSource.Access,
    reason: RoutineReason.AssistantInactive, affectedRun: input.occurrenceId, next: saved.next, cause: input.cause };
  return routineControlSchema.parse(data);
}
/** Confirm that the stored pause records this same loss of access. */
function receipt(row: StoredEvent, event: EventEnvelope)
{
  if (row.event.type !== event.type || row.event.commandId !== event.commandId ||
      row.event.subject !== event.subject || row.event.silo !== event.silo ||
      !isDeepStrictEqual(row.event.principal, event.principal) ||
      !isDeepStrictEqual(row.event.data, event.data)) {
    throw new Error('Changed pause');
  }
  return { status: RoutineReply.Confirmed, eventId: row.event.id, position: row.sequence };
}

/** Save prohibition only. Apply budget Stop and connected interruption separately. */
export async function pauseRoutineAfterDeactivation(store: EventStore, silo: string, raw: Input)
{
  try {
    const input = restrictRoutineInput.parse(raw);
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
      if (row.event.type === RoutineEventType.Due) {
        claimPosition = row.sequence;
      }
    }
    const data = pauseData(state, input, position);
    // Finish routine history before reading the small assistant stream and starting the write limit.
    const positions = await readRoutineDeactivation(store, state, input.cause, claimPosition,
      performance.now() + evidenceTimeoutMs);
    const event: EventEnvelope = serverEvent({ commandId, type: RoutineEventType.Paused,
      silo, subject, principal: { kind: PrincipalKind.System, id: EventSource.Server },
      data });
    if (previous) {
      return receipt(previous, event);
    }
    const access = await ownershipWriteAccess(store, positions);
    const change = { event, expectedSequence: position,
      deadline: access.deadline, historyChecked: true as const, checkAccess: access };
    const result = await store.append(change);
    if (result.status !== AppendStatus.Appended) {
      throw new Error('Pause not saved');
    }
    const row = await store.readEvent(result.sequence, performance.now() + evidenceTimeoutMs);
    return receipt(row, event);
  } catch {
    throw new Error('Routine assistant pause refused');
  }
}
