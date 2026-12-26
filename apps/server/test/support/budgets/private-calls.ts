/** @file Reserve private calls and verify their reported outcome and charge. */

import assert from 'node:assert/strict';

import type { StoredEvent } from '@opencrane/event-store/contract';
import { EffectEventType } from '@opencrane/events-effects';
import type { BudgetActor } from '@opencrane/models/budget-actor';
import type { EffectStatus } from '@opencrane/protocol-models-effects/types';

/** Reserve the same private call for each effect list, detail and settlement check. */
export function beginPrivateCall(actor: BudgetActor)
{
  const call = {
    model: 'gpt-6.1-sol', priceTableId: 'openai-2026-10-02-all-eur95',
    computerId: 'computer', assistantId: 'personal-alice', requesterId: 'alice',
    conversationId: 'private-conversation', turnId: 'private-turn', threadId: 'private-thread',
    payingGroupId: 'installation-default', contextDigest: '0'.repeat(64),
  };
  return actor.beginCall(call);
}

/** Select the report that the actor must settle for each completed call. */
export function observedCall(row: StoredEvent)
{
  return row.event.type === EffectEventType.Observed;
}

/** Keep the expected order, failure reason and charges independent of the HTTP implementation. */
export function checkSpendingEffects(effects: EffectStatus[], permits: string[])
{
  /** Compare the returned order with the order in which the actor reserved each call. */
  function permit(effect: EffectStatus)
  {
    return effect.permitId;
  }
  const ids = effects.map(permit);
  assert.equal(effects.length, 50);
  assert.deepEqual(ids, permits);
  for (const effect of effects.slice(0, 25)) {
    assert.equal(effect.state, 'outcome_unknown');
    assert.equal(effect.reservedCents, 0);
    assert.equal(effect.settledCents, null);
    assert.deepEqual(effect.reasons, ['settle_timeout']);
  }
  for (const effect of effects.slice(25)) {
    assert.equal(effect.state, 'settled');
    assert.equal(effect.reservedCents, 0);
    assert.equal(effect.settledCents, 1);
    assert.deepEqual(effect.reasons, []);
  }
}
