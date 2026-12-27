/** @file Match the recorded turn authority to the original budget allocation before admission. */

import { isDeepStrictEqual } from 'node:util';

import {
  checkTurnOrigin, readTurnOrigin, TurnOriginRefused,
} from '@opencrane/authz/checks/turn-origin';
import type { BudgetState } from '@opencrane/budgets-replay/types';
import { withinBudgetDeadline } from '@opencrane/budgets-writer';
import type { StoredEvent } from '@opencrane/event-store/contract';
import type { EventStore } from '@opencrane/event-store/jetstream';
import { isEventStoreUnavailable } from '@opencrane/event-store-nats-connection';
import { readEventAt } from '@opencrane/event-store-reads-positions/at';
import { budgetRootAllowanceSetDataSchema } from '@opencrane/events-budgets/roots';
import { TurnExecutionMode } from '@opencrane/events-conversations-turns/fields';
import { EventSource, PrincipalKind } from '@opencrane/events-envelope';
import { data } from '@opencrane/events-envelope/fields';
import { BudgetEventType } from '@opencrane/events-fields/budget';

/** Read the active turn and its existing allocation without granting access to the writer. */
type EvidenceSource = {
  readonly silo: string;
  readonly store: Pick<EventStore, 'head' | 'readStream'>;
  readonly state: Pick<BudgetState, 'roots'>;
};

type Identity = Parameters<typeof readTurnOrigin>[1];
type Origin = NonNullable<ReturnType<typeof readTurnOrigin>>;
type CheckedOrigin = Awaited<ReturnType<typeof checkTurnOrigin>>;

const preparationWindowMs = 10_000;
const allocationUnavailable = 'Budget append unavailable';
const recordedAllowance = budgetRootAllowanceSetDataSchema.strip();

/** Preserve an existing refusal and keep storage and timeout failures distinguishable. */
function isKnownAllocationFailure(failure: Error): boolean
{
  if (failure instanceof TurnOriginRefused)
    return true;
  return isEventStoreUnavailable(failure) || failure.message === allocationUnavailable;
}

/** Load the original claim and budget proof before starting the short access check. */
export async function prepareTurnAllocation(
  source: EvidenceSource, claims: Identity, conversation: StoredEvent[], turn: StoredEvent,
)
{
  try {
    const origin = readTurnOrigin(conversation, claims, source.silo);
    if (!origin)
      return undefined;
    const deadline = performance.now() + preparationWindowMs;
    const evidence = load(source, claims, origin, turn, deadline);
    return await withinBudgetDeadline(evidence, deadline);
  } catch (cause) {
    if (cause instanceof Error && isKnownAllocationFailure(cause))
      throw cause;
    throw new TurnOriginRefused({ cause });
  }
}

/** Reuse the checked turn on each revalidation without granting a fresh deadline. */
async function load(
  source: EvidenceSource, claims: Identity, origin: Origin, turn: StoredEvent, deadline: number,
)
{
  const evidence = await checkTurnOrigin(source.store, claims, origin, turn, deadline);
  await requireAllocation(source, claims, evidence, turn, deadline);

  /** Finish the saved turn check before the access deadline or keep the request unavailable. */
  async function confirm(accessDeadline: number): Promise<void>
  {
    try {
      const check = evidence.confirm(accessDeadline);
      await withinBudgetDeadline(check, accessDeadline);
    } catch (cause) {
      if (cause instanceof Error && isKnownAllocationFailure(cause))
        throw cause;
      throw new TurnOriginRefused({ cause });
    }
  }
  return { confirm };
}

/** Match the paid turn and the recorded allowance before granting access. */
async function requireAllocation(
  source: EvidenceSource, claims: Identity, evidence: CheckedOrigin, turn: StoredEvent, deadline: number,
)
{
  const { admission, payer, messageId } = evidence;
  /** Locate the original root for this conversation and turn. */
  function matchesRoot(root: BudgetState['roots'][number])
  {
    return root.conversationId === claims.conversation && root.turnId === claims.turn;
  }

  const root = source.state.roots.find(matchesRoot);
  const started = data(turn.event);
  if (!root || root.position !== admission.position || !root.preparationDigest ||
      started['rootId'] !== root.rootId || started['messageId'] !== messageId ||
      started['executionMode'] !== TurnExecutionMode.Restricted)
    throw new TurnOriginRefused();
  const identity = {
    requesterId: claims.requester, assistantId: claims.assistant,
    payingGroupId: payer, computerId: claims.computer, generation: claims.generation,
    threadId: claims.thread,
  };
  const fields = ['requesterId', 'assistantId', 'payingGroupId', 'computerId',
    'generation', 'threadId'] as const;
  for (const field of fields) {
    if (root[field] !== identity[field])
      throw new TurnOriginRefused();
  }
  const subject = `budget-${source.silo}`;
  const allocation = await readEventAt(source.store, subject, admission.position, deadline);
  const expected = recordedAllowance.parse(root);
  const principal = { kind: PrincipalKind.System, id: EventSource.Models };
  if (!allocation || allocation.event.id !== admission.eventId ||
      allocation.event.type !== BudgetEventType.RootAllowanceSet ||
      allocation.event.source !== EventSource.Models ||
      !isDeepStrictEqual(allocation.event.principal, principal) ||
      !isDeepStrictEqual(allocation.event.data, expected))
    throw new TurnOriginRefused();
}
