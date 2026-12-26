import { expect } from 'vitest';
import type { BudgetActor } from '@opencrane/models/budget-actor';
import { priceTableId } from '@opencrane/models-pricing';
import { history } from '@opencrane/event-store/event-history';

type Limit = { scope: 'global' } | { scope: 'paying_group' | 'assistant'; scopeId: string };

export function otherBudgetCall() {
  return { requesterId: 'other', conversationId: 'other-conversation',
    turnId: 'other-turn', threadId: 'other-thread', assistantId: 'other-assistant',
    computerId: 'other-computer', payingGroupId: 'other-group', model: 'gpt-6-luna',
    priceTableId, contextDigest: '0'.repeat(64) };
}

// A competing edit can refuse the change without throwing.
export async function setRoutineBudgetToZero(actor: BudgetActor) {
  const limit = { scope: 'global', ceilingCents: 0, dailyCeilingCents: 0, setBy: 'admin' };
  const saved = await actor.configure(limit);
  expect(saved.status).toBe('appended');
}

// Charge a different turn so the routine must check current usage before it starts.
export async function exhaustRoutineBudget(actor: BudgetActor, limit: Limit) {
  const call = otherBudgetCall();
  if (limit.scope === 'paying_group') call.payingGroupId = limit.scopeId;
  if (limit.scope === 'assistant') call.assistantId = limit.scopeId;
  await actor.configure({ ...limit, ceilingCents: 1, setBy: 'admin' });
  const id = await actor.beginCall(call);
  // Luna charges 1.045 cents for this report, just over the one-cent limit.
  await actor.effect(id, { inputTokens: 100_000, outputTokens: 2_000 });
  const reports = await history(actor.store, 'effect-' + id, actor.silo);
  await actor.settleRecorded(id, reports.at(-1)!.event.id);
  const followUp = { ...call, turnId: 'refused-turn' };
  await expect(actor.beginCall(followUp)).rejects.toThrow('spending cap');
  expect(actor.state.stops.at(-1)?.reasons).toMatchObject([
    { ...limit, reason: 'limit_reached', ceilingCents: 1, settledCents: 1, attemptedBoundCents: 0 },
  ]);
}
