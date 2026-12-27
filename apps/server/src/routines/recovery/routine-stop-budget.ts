/** @file Apply a saved routine restriction to its existing budget allocation. */
import { z } from 'zod';

import { recordIdSchema } from '@opencrane/events-fields/ids';
import { computerSummary } from '@opencrane/auth-computers/summary';
import { computerTurnClosedDataSchema } from '@opencrane/events-computers-turns';
import type { RoutineState } from '@opencrane/events-routines-state/models/routine-state';
import { readStreamSummary } from '@opencrane/event-store-reads-summary';
import { readEventAt } from '@opencrane/event-store-reads-positions/at';
import type { EventStore } from '@opencrane/event-store/jetstream';
import { readRootStopEvidence } from '@opencrane/budgets-stop-evidence';
import type { BudgetActor } from '@opencrane/budgets-actor';
import { chatTask } from '@opencrane/models-routing';
import { nativeTurnCompleted } from '@opencrane/events-conversations-turns/fields';

import { finishRoutine } from './routine-finish.ts';
import { evidenceReference } from '../command-inputs.ts';
import { RoutineReply, evidenceTimeoutMs } from '../choices.ts';

type Options = { enabled?: boolean; replay?: boolean; requireCurrent?: () => Promise<void> };
type Run = NonNullable<RoutineState['activeRun']>;

const referenceSchema = z.strictObject({
  routineId: recordIdSchema,
  ...evidenceReference.shape,
});

/** Apply saved Stop, Pause or Retire intent only in explicitly enabled live work. */
export async function applyRoutineStop(store: EventStore, silo: string, raw: z.input<typeof referenceSchema>,
  actor: BudgetActor, options: Options = {})
{
  if (options.enabled !== true || options.replay === true) {
    return { status: RoutineReply.Disabled };
  }
  try {
    if (actor.store !== store || actor.silo !== silo) {
      throw new Error('Actor mismatch');
    }
    const reference = referenceSchema.parse(raw);
    const subject = `routine-${reference.routineId}`;
    const source = await readRootStopEvidence(store, subject, reference.position);
    const run = source.routine?.activeRun;
    if (!run || source.event.silo !== silo || source.event.id !== reference.eventId) {
      throw new Error('Source mismatch');
    }
    const { conversationId, turnId, definition } = run;
    /** Match this run’s conversation, turn and other recorded identities to an allocation. */
    function matches(root: BudgetActor['state']['roots'][number])
    {
      return root.conversationId === conversationId && root.turnId === turnId &&
        root.requesterId === definition.ownerId &&
        root.assistantId === definition.assistantId &&
        root.payingGroupId === definition.payingGroupId;
    }
    const root = actor.state.roots.find(matches);
    // Keep intent when allocation has not finished. Never create capacity for cleanup.
    if (!root) {
      return { status: RoutineReply.Pending };
    }
    await options.requireCurrent?.();
    await actor.stopRoot(root.rootId, 'routine_stop', subject, source.sequence);
    await finishClosedRun(store, silo, run, options);
    return { status: RoutineReply.Confirmed };
  } catch {
    throw new Error('Routine budget Stop unavailable');
  }
}

/** Request completion only when the Computer has already recorded closure. */
async function finishClosedRun(store: EventStore, silo: string, run: Run, options: Options)
{
  const computerSubject = `computer-${run.definition.assistantId}`;
  /** Locate the first recorded closure for this turn in the Computer summary. */
  function closedPosition(summary: Parameters<typeof computerSummary.add>[0])
  {
    return summary.turns.get(run.turnId)?.firstClose?.sequence;
  }
  const deadline = performance.now() + evidenceTimeoutMs;
  const position = await readStreamSummary(store, silo, computerSubject,
    computerSummary, deadline, closedPosition);
  if (position === undefined) {
    return;
  }
  const closed = await readEventAt(store, computerSubject, position, deadline);
  if (!closed) {
    throw new Error('Closure unavailable');
  }
  const terminal = computerTurnClosedDataSchema.parse(closed.event.data);
  if (terminal.task !== chatTask || terminal.nativeTermination !== nativeTurnCompleted) {
    return;
  }
  const input = { routineId: run.routineId, occurrenceId: run.occurrenceId,
    terminalEvidence: { eventId: closed.event.id, position } };
  await finishRoutine(store, silo, input, options);
}
