/** @file Stop a routine run after its tool approval expires or is denied. */
import { z } from 'zod';

import { serverEvent } from '@opencrane/event-store-commands/server-event';
import { sha256Hex } from '@opencrane/events-digest';
import { foldRoutineHistory } from '@opencrane/authz/routine-history';
import type { EventStore } from '@opencrane/event-store/jetstream';
import type { StoredEvent } from '@opencrane/event-store/contract';
import type { RoutineState } from '@opencrane/events-routines-state/models/routine-state';
import type { EventEnvelope } from '@opencrane/events-envelope/types';
import { readRootStopEvidence } from '@opencrane/budgets-stop-evidence';
import { readRoutineApproval } from '@opencrane/budgets-stop-evidence/routine-approval';
import { history } from '@opencrane/event-store/event-history';
import { RoutineEventType, routineStopSchema } from '@opencrane/events-routines-records';
import { EventSource, PrincipalKind } from '@opencrane/events-envelope';
import { AppendStatus } from '@opencrane/event-store-receipts';

import { restrictRoutineInput } from '../command-inputs.ts';
import { RoutineReply, RoutineSource, appendTimeoutMs, evidenceTimeoutMs } from '../choices.ts';

/** Identify a confirmed stop by the saved event and position. */
function receipt(row: StoredEvent)
{
  return { status: RoutineReply.Confirmed, eventId: row.event.id, position: row.sequence };
}

/** Check both the approval command and the evidence for stopping this root. */
async function checkedReceipt(store: EventStore, subject: string, row: StoredEvent,
  commandId: string, deadline: number)
{
  const stop = routineStopSchema.parse(row.event.data);
  if (row.event.type !== RoutineEventType.StopRequested || stop.source !== RoutineSource.Approval ||
      row.event.commandId !== commandId) {
    throw new Error('Changed Stop');
  }
  await readRootStopEvidence(store, subject, row.sequence, deadline);
  return receipt(row);
}

/** Require the expected organisation, occurrence, stream position and routine revisions. */
function requireRun(state: RoutineState | undefined, input: z.infer<typeof restrictRoutineInput>,
  position: number, silo: string)
{
  const run = state?.activeRun;
  if (!state || !run || state.silo !== silo || run.occurrenceId !== input.occurrenceId ||
      position !== input.expectedPosition ||
      run.definitionRevision !== input.expectedDefinitionRevision ||
      run.scheduleRevision !== input.expectedScheduleRevision ||
      run.controlRevision !== input.expectedControlRevision) {
    throw new Error('Changed routine');
  }
  return { state, run };
}

/** Save Stop first. Retry budget and private-thread cleanup separately. */
export async function stopRoutineAfterApproval(store: EventStore, silo: string, raw: z.input<typeof restrictRoutineInput>)
{
  try {
    const input = restrictRoutineInput.parse(raw);
    const identity = [silo, input.routineId, input.occurrenceId];
    const identityText = JSON.stringify(identity);
    const commandId = `routine-approval:${sha256Hex(identityText)}`;
    const subject = `routine-${input.routineId}`;
    const deadline = performance.now() + evidenceTimeoutMs;
    const rows = await history(store, subject, silo, deadline);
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
    const checked = requireRun(state, input, position, silo);
    const run = checked.run;
    const reason = await readRoutineApproval(store, state, input.cause, claimPosition, deadline);
    if (previous) {
      return await checkedReceipt(store, subject, previous, commandId, deadline);
    }
    const stop = { version: 1, routineId: input.routineId,
      occurrenceId: run.occurrenceId, rootId: run.rootId, conversationId: run.conversationId,
      messageId: run.messageId, turnId: run.turnId, definitionRevision: run.definitionRevision,
      scheduleRevision: run.scheduleRevision, controlRevision: run.controlRevision,
      actorId: EventSource.Server, source: RoutineSource.Approval, reason, cause: input.cause,
      affectedRun: run.occurrenceId, next: checked.state.definition!.next };
    const data = routineStopSchema.parse(stop);
    const event: EventEnvelope = serverEvent({ commandId, subject, silo,
      type: RoutineEventType.StopRequested,
      principal: { kind: PrincipalKind.System, id: EventSource.Server },
      data });
    const change = { event, expectedSequence: position,
      deadline: performance.now() + appendTimeoutMs, historyChecked: true as const };
    const result = await store.append(change);
    if (result.status === AppendStatus.Conflict) {
      const latest = await history(store, subject, silo, deadline);
      /** Find the original command after competing writes to the routine. */
      function sameCommand(row: StoredEvent)
      {
        return row.event.commandId === commandId;
      }
      const saved = latest.find(sameCommand);
      if (saved) {
        return await checkedReceipt(store, subject, saved, commandId, deadline);
      }
    }
    if (result.status !== AppendStatus.Appended) {
      throw new Error('Stop not saved');
    }
    // Read the first saved event after deduplication; another terminal cause may have won.
    const saved = await store.readEvent(result.sequence, deadline);
    return await checkedReceipt(store, subject, saved, commandId, deadline);
  } catch {
    throw new Error('Routine approval Stop refused');
  }
}
