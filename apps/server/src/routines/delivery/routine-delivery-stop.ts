/** @file Record a stop when a routine delivery may have reached the Computer. */
import { serverEvent } from '@opencrane/event-store-commands/server-event';
import { isDeepStrictEqual } from 'node:util';
import { foldRoutineHistory } from '@opencrane/authz/routine-history';
import { affectedRoutineOccurrence } from './routine-bridge.ts';
import type { EventStore } from '@opencrane/event-store/jetstream';
import { routineActivationSchema, routineStopSchema } from '@opencrane/events-routines-records';
import type { RoutineState } from '@opencrane/events-routines-state/models/routine-state';
import { readRootStopEvidence } from '@opencrane/budgets-stop-evidence';
import { history } from '@opencrane/event-store/event-history';

type Admission = { routineId: string; eventId: string; position: number };

// Stop further delivery without releasing the occupied run or claiming native termination.
/** Save or verify a stop for this attempt without claiming that execution has ended. */
export async function stopUnconfirmedRoutine(store: EventStore, silo: string,
  admission: Admission, reason: 'start_unconfirmed' | 'credential_changed' = 'start_unconfirmed') {
  const subject = `routine-${admission.routineId}`;
  const deadline = performance.now() + 10_000;
  const rows = await history(store, subject, silo, deadline);
  let state: RoutineState | undefined;
  let activation: ReturnType<typeof routineActivationSchema.parse> | undefined;
  const completed = new Map<string, NonNullable<RoutineState['activeRun']>>();
  for (const row of rows) {
    if (row.sequence === admission.position && row.event.id === admission.eventId &&
        row.event.type === 'routine.run_activation_admitted') {
      activation = routineActivationSchema.parse(row.event.data);
    }
    const affected = affectedRoutineOccurrence(row.event.type, row.event.data);
    if (activation && affected === activation.occurrenceId) {
      // Keep an existing checked prohibition when it cancels the delivery wait.
      await readRootStopEvidence(store, subject, row.sequence, deadline);
      return;
    }
    state = foldRoutineHistory(state, row.event, completed);
  }
  if (!activation || !state?.activeRun || !isDeepStrictEqual(state.activation, activation)) {
    throw new Error('Routine delivery Stop unavailable');
  }
  const { senderAttemptId: _attempt, admission: _allocation, ...run } = activation;
  const cause = { eventId: admission.eventId, position: admission.position };
  const stop = { ...run, actorId: 'opencrane-server', source: 'delivery',
    reason, affectedRun: run.occurrenceId,
    next: state.definition!.next, cause };
  const data = routineStopSchema.parse(stop);
  const id = `routine-delivery-${run.occurrenceId}`;
  const event = serverEvent({ id, commandId: id, subject, silo, data,
    type: 'routine.run_stop_requested',
    principal: { kind: 'system' as const, id: 'opencrane-server' },
    });
  // Save only a prohibition. Lost leadership must not prevent cancelling its own attempt.
  const appendDeadline = Math.min(deadline, performance.now() + 2000);
  const change = { event, expectedSequence: rows.at(-1)!.sequence,
    deadline: appendDeadline, historyChecked: true as const };
  const result = await store.append(change);
  if (result.status !== 'appended') {
    throw new Error('Routine delivery Stop unavailable');
  }
}
