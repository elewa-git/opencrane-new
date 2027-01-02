/** @file Apply saved routine stops while the budget leader remains current. */
import { foldRoutineHistory } from '@opencrane/authz/routine-history';
import { conversationCreatedDataSchema } from '@opencrane/events-conversations-membership';
import type { RoutineState } from '@opencrane/events-routines-state/models/routine-state';
import type { BudgetActor } from '@opencrane/budgets-actor';
import { history } from '@opencrane/event-store/event-history';
import { readChatFacts } from '@opencrane/conversations-history-summary';

import { affectedRoutineOccurrence } from '../delivery/routine-bridge.ts';
import { applyRoutineStop } from './routine-stop-budget.ts';

type LifecycleOptions = { enabled?: boolean; replay?: boolean };

/** Find a saved restriction for the active run that owns this budget allocation. */
async function reconcileRoot(actor: BudgetActor, root: BudgetActor['state']['roots'][number],
  requireCurrent: () => Promise<void>)
{
  const chat = await readChatFacts(actor.store, actor.silo, root.conversationId, root.turnId);
  const created = conversationCreatedDataSchema.parse(chat.created);
  if (!('routinePreparation' in created) || !created.routinePreparation) {
    return;
  }
  const preparation = created.routinePreparation;
  const subject = `routine-${preparation.routineId}`;
  const rows = await history(actor.store, subject, actor.silo, performance.now() + 10_000);
  let state: RoutineState | undefined;
  const completed = new Map<string, NonNullable<RoutineState['activeRun']>>();
  let source: (typeof rows)[number] | undefined;
  for (const row of rows) {
    state = foldRoutineHistory(state, row.event, completed);
    const affected = affectedRoutineOccurrence(row.event.type, row.event.data);
    if (!source && affected === preparation.occurrenceId) {
      source = row;
    }
  }
  if (!source || state?.activeRun?.occurrenceId !== preparation.occurrenceId ||
      state.activeRun.conversationId !== root.conversationId ||
      state.activeRun.turnId !== root.turnId) {
    return;
  }
  const reference = { routineId: preparation.routineId,
    eventId: source.event.id, position: source.sequence };
  const cleanupOptions = { enabled: true, requireCurrent };
  await applyRoutineStop(actor.store, actor.silo, reference, actor, cleanupOptions);
}

/** Reconcile saved work with the existing budget leader. Never admit or dispatch a turn. */
export function routineLifecycle(actor: BudgetActor, requireCurrent: () => Promise<void>,
  options: LifecycleOptions = {})
{
  let previousPosition: number | undefined;
  /** Check prepared allocations after new events and leave incomplete cleanup for retry. */
  async function poll()
  {
    if (options.enabled !== true || options.replay === true) {
      return;
    }
    await requireCurrent();
    const position = await actor.store.head();
    if (position === previousPosition) {
      return;
    }
    let complete = true;
    for (const root of actor.state.roots) {
      if (!root.preparationDigest) {
        continue;
      }
      try {
        await requireCurrent();
        await reconcileRoot(actor, root, requireCurrent);
      } catch {
        // Retry saved evidence next time, without blocking another root's cleanup.
        complete = false;
      }
    }
    if (complete) {
      previousPosition = position;
    }
  }
  return { poll };
}
