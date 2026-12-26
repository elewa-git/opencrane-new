/** @file Check that a stopped root identifies the source record that ended its allowance. */
import { assert, it } from 'vitest';

import { budgetRootStoppedDataSchema } from '../src/budget-root.ts';

const reasons = ['requester_stop', 'turn_ended', 'access_revoked', 'routine_stop'] as const;

function acceptsSource(reason: typeof reasons[number])
{
  const stop = {
    rootId: 'root', reason, sourceSubject: 'conversation-chat',
    sourcePosition: 3, sourceEventId: 'event',
  };
  assert.isTrue(budgetRootStoppedDataSchema.safeParse(stop).success);
  for (const field of ['rootId', 'sourceSubject', 'sourceEventId'] as const)
  {
    assert.isFalse(budgetRootStoppedDataSchema.safeParse({ ...stop, [field]: '' }).success);
  }
  for (const sourcePosition of [0, -1, 1.5, Number.MAX_SAFE_INTEGER + 1])
  {
    assert.isFalse(budgetRootStoppedDataSchema.safeParse({ ...stop, sourcePosition }).success);
  }
  for (const field of ['sourceSubject', 'sourcePosition', 'sourceEventId'] as const)
  {
    const missing: Partial<typeof stop> = { ...stop };
    delete missing[field];
    assert.isFalse(budgetRootStoppedDataSchema.safeParse(missing).success);
  }
  const mixed = { ...stop, stopId: 'ceiling-stop' };
  assert.isFalse(budgetRootStoppedDataSchema.safeParse(mixed).success);
}

const stopReasons = it.each(reasons);
stopReasons('requires the exact source reference for %s', acceptsSource);
