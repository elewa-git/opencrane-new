import { assert, it } from 'vitest';

import { memberBudgetSchema } from '@opencrane/protocol-models-budgets/member';

import { chatContextSubscribeSchema } from '../src/chat-context.ts';
import { serverMessageSchema } from '../src/messages.ts';

const budget = {
  limitCents: 2000, usedCents: 43, leftCents: 1957, resetAt: '2027-01-01T00:00:00.000Z',
  models: [{ model: 'gpt-6-luna', usedCents: 43 }],
};
const context = {
  type: 'context', topic: 'chat-context',
  data: { memberId: 'alice', assistantId: 'personal-alice' },
};

function acceptsOptionalBudget()
{
  assert.deepEqual(serverMessageSchema.parse(context), context);
  const current = { ...context, budget };
  assert.deepEqual(serverMessageSchema.parse(current), current);
  const subscription = { type: 'subscribe', topic: 'chat-context', budget: true };
  assert.deepEqual(chatContextSubscribeSchema.parse(subscription), subscription);
}
it('keeps old context messages readable and permits an optional private budget summary',
  acceptsOptionalBudget);

const invalidBudgets = [
  { ...budget, limitCents: -1 }, { ...budget, usedCents: 0.5 },
  { ...budget, leftCents: -1 }, { ...budget, resetAt: 'tomorrow' },
  { ...budget, requesterId: 'bob' }, { ...budget, reservations: [] },
  { ...budget, models: [{ model: 'gpt-6-luna', usedCents: -1 }] },
];

function refusesInvalidBudget(input: typeof invalidBudgets[number])
{
  assert.isFalse(memberBudgetSchema.safeParse(input).success);
}
it.each(invalidBudgets)('refuses malformed money or additional spending detail: %j', refusesInvalidBudget);
