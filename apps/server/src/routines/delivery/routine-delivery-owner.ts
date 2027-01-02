/** @file Keep routine delivery tied to the current budget leader for a silo. */
import type { EventStore } from '@opencrane/event-store/jetstream';
import type { BudgetActor } from '@opencrane/budgets-actor';

interface RoutineBudgetOwner {
  actor: BudgetActor;
  store: EventStore;
  silo: string;
  signal: AbortSignal;
  requireCurrent: (deadline: number) => Promise<void>;
  checkCurrent: (deadline: number) => Promise<boolean>;
}

const owners = new WeakMap<EventStore, Map<string, RoutineBudgetOwner>>();
const boundOwners = new WeakSet<RoutineBudgetOwner>();

/** Bind routine money to the actor already held by the budget leader. */
export function bindRoutineBudgetOwner(actor: BudgetActor, store: EventStore, silo: string,
  signal: AbortSignal, requireLeader: (deadline: number) => Promise<void>): RoutineBudgetOwner
{
  if (actor.store !== store || actor.silo !== silo || signal.aborted) {
    throw new Error('Routine budget owner unavailable');
  }
  let bySilo = owners.get(store);
  if (!bySilo) {
    bySilo = new Map<string, RoutineBudgetOwner>();
    owners.set(store, bySilo);
  }
  const previous = bySilo.get(silo);
  if (previous && !previous.signal.aborted) {
    throw new Error('Routine budget owner unavailable');
  }
  /** Require live leadership before the deadline and reject cancellation during the check. */
  async function requireCurrent(deadline: number)
  {
    if (signal.aborted || performance.now() >= deadline) {
      throw new Error('Routine budget owner unavailable');
    }
    await requireLeader(deadline);
    if (performance.now() >= deadline) {
      throw new Error('Routine budget owner unavailable');
    }
    // Preserve the stop reason only after the original session has proved it still holds the lease.
    signal.throwIfAborted();
  }
  /** Report a failed leadership check without exposing the private cause to a sender. */
  async function checkCurrent(deadline: number)
  {
    try {
      await requireCurrent(deadline);
      return true;
    } catch {
      return false;
    }
  }
  const owner = { actor, store, silo, signal, requireCurrent, checkCurrent };
  bySilo.set(silo, owner);
  boundOwners.add(owner);
  return owner;
}

/** Accept only the current binding for this budget actor, event store and silo. */
export function routineBudgetOwnerMatches(owner: RoutineBudgetOwner,
  actor: BudgetActor, store: EventStore, silo: string)
{
  const bySilo = owners.get(store);
  const currentOwner = bySilo?.get(silo);
  return boundOwners.has(owner) && owner.actor === actor && owner.store === store &&
    owner.silo === silo && !owner.signal.aborted && currentOwner === owner;
}
