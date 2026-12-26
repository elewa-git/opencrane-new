/** @file Check the saved budget allocation before permitting access to a prepared turn. */

import { isDeepStrictEqual } from 'node:util';
import { foldRoutineHistory } from '@opencrane/authz/routines';
import { isEventStoreUnavailable } from '@opencrane/event-store/nats-connection';
import { readEventAt } from '@opencrane/event-store/read-event-at';
import type { StoredEvent } from '@opencrane/event-store/contract';
import { budgetRootAllowanceSetDataSchema } from '@opencrane/events-budgets/roots';
import { preparation, requireRun, RoutineDispatchRefused } from '@opencrane/authz/checks/turn-origin';
import type { RoutineState } from '@opencrane/events/routine-fold';
import type { BudgetState } from '@opencrane/budgets-replay/types';
import type { EventStore } from '@opencrane/event-store/jetstream';
import { withinBudgetDeadline } from '@opencrane/budgets-writer';
import { data } from '@opencrane/events-envelope/fields';

/** Read the active turn and its existing allocation without granting access to the writer. */
type EvidenceSource = {
  readonly silo: string;
  readonly store: Pick<EventStore, 'head' | 'readStream'>;
  readonly state: Pick<BudgetState, 'roots'>;
};

type Identity = Parameters<typeof preparation>[1];
type Run = NonNullable<RoutineState['activeRun']>;

/** Preserve storage failures separately from a refusal to run. */
function refuseRoutineDispatch(error: unknown): never {
  // Preserve failed reads and the timer's error without claiming a saved refusal.
  if (isEventStoreUnavailable(error) ||
      (error instanceof Error && error.message === 'Budget append unavailable')) {
    throw error;
  }
  throw new RoutineDispatchRefused();
}

/** Load routine evidence before access; later checks read only changes to this routine. */
export async function prepareRoutineDispatch(actor: EvidenceSource, claims: Identity,
  conversation: StoredEvent[], turn: StoredEvent) {
  try {
    const saved = preparation(conversation, claims, actor.silo);
    if (!saved) {
      return undefined;
    }
    const deadline = performance.now() + 10_000;
    return await withinBudgetDeadline(load(actor, claims, saved, turn, deadline), deadline);
  } catch (error) {
    refuseRoutineDispatch(error);
  }
}

/** Check the recorded run and keep its position for later access checks. */
async function load(actor: EvidenceSource, claims: Identity,
  saved: NonNullable<ReturnType<typeof preparation>>, turn: StoredEvent, deadline: number) {
  const { store, silo } = actor;
  const { marker, payer } = saved;
  const subject = `routine-${marker.routineId}`;
  let state: RoutineState | undefined;
  let position = 0;
  let claim: StoredEvent | undefined;
  const completed = new Map<string, Run>();
  /** Read only new records after the previous access check. */
  async function readChanges(deadline: number) {
    const latest = await store.head(subject, deadline);
    if (latest < position) {
      throw new Error('Routine dispatch refused');
    }
    if (latest === position) {
      return;
    }
    for await (const row of store.readStream(subject, position + 1, deadline)) {
      if (row.sequence > latest) {
        break;
      }
      if (row.sequence <= position || row.event.silo !== silo || row.event.subject !== subject) {
        throw new Error('Routine dispatch refused');
      }
      if (position === 0 && row.event.type !== 'routine.created') {
        throw new Error('Routine dispatch refused');
      }
      state = foldRoutineHistory(state, row.event, completed);
      position = row.sequence;
      if (position === marker.claimPosition) {
        if (row.event.id !== marker.claimId || row.event.type !== 'routine.due') {
          throw new Error('Routine dispatch refused');
        }
        claim = row;
      }
    }
    if (position !== latest) {
      throw new Error('Routine dispatch refused');
    }
    if (performance.now() >= deadline) {
      throw new Error('Budget append unavailable');
    }
  }
  await readChanges(deadline);
  const run = requireRun(state, marker.occurrenceId);
  if (!claim || !isDeepStrictEqual(claim.event.data, run) ||
      run.conversationId !== claims.conversation || run.turnId !== claims.turn ||
      run.definition.ownerId !== claims.requester || run.definition.assistantId !== claims.assistant ||
      run.definition.payingGroupId !== payer || data(turn.event)['payingGroupId'] !== payer) {
    throw new Error('Routine dispatch refused');
  }
  const admission = state!.activation!.admission;
  await requireAllocation(actor, claims, payer, admission, turn, run, deadline);
  /** Refuse a changed admission even if the request is already waiting to send. */
  async function check(deadline: number) {
    while (true) {
      await readChanges(deadline);
      const current = requireRun(state, marker.occurrenceId);
      if (!isDeepStrictEqual(current, run) ||
          !isDeepStrictEqual(state!.activation!.admission, admission)) {
        throw new Error('Routine dispatch refused');
      }
      // Catch prohibition saved while the incremental read was waiting.
      const latest = await store.head(subject, deadline);
      if (latest === position) {
        return;
      }
    }
  }
  /** Recheck the saved position within the original deadline. */
  async function confirm(deadline: number) {
    try {
      await withinBudgetDeadline(check(deadline), deadline);
    } catch (error) {
      refuseRoutineDispatch(error);
    }
  }
  return { confirm };
}

/** Match the paid turn and the recorded allowance before granting access. */
async function requireAllocation(actor: EvidenceSource, claims: Identity, payer: string | undefined,
  admission: NonNullable<RoutineState['activation']>['admission'], turn: StoredEvent,
  run: Run, deadline: number) {
  /** Locate the single root that pays for this turn. */
  function matchesRoot(root: EvidenceSource['state']['roots'][number]) {
    return root.conversationId === claims.conversation && root.turnId === claims.turn;
  }
  const root = actor.state.roots.find(matchesRoot);
  const started = data(turn.event);
  if (!root || root.position !== admission.position || !root.preparationDigest ||
      started['rootId'] !== root.rootId || started['messageId'] !== run.messageId ||
      started['executionMode'] !== 'restricted') {
    throw new Error('Routine dispatch refused');
  }
  const identity = { requesterId: claims.requester, assistantId: claims.assistant,
    payingGroupId: payer, computerId: claims.computer, generation: claims.generation,
    threadId: claims.thread };
  const fields = ['requesterId', 'assistantId', 'payingGroupId', 'computerId',
    'generation', 'threadId'] as const;
  for (const field of fields) {
    if (root[field] !== identity[field]) {
      throw new Error('Routine dispatch refused');
    }
  }
  const subject = `budget-${actor.silo}`;
  const allocation = await readEventAt(actor.store, subject, admission.position, deadline);
  const expected = budgetRootAllowanceSetDataSchema.strip().parse(root);
  const principal = { kind: 'system', id: 'models' };
  if (!allocation || allocation.event.id !== admission.eventId ||
      allocation.event.type !== 'budget.root_allowance_set' || allocation.event.source !== 'models' ||
      !isDeepStrictEqual(allocation.event.principal, principal) ||
      !isDeepStrictEqual(allocation.event.data, expected)) {
    throw new Error('Routine dispatch refused');
  }
}
