import { expect, it } from 'vitest';

import { memberBudgetSchema } from '@opencrane/protocol-models-budgets/member';

import { chatContextSubscribeSchema } from '../src/chat-context.ts';
import { serverMessageSchema } from '../src/messages.ts';

const budget = {
  limitCents: 2000, usedCents: 43, leftCents: 1957, resetAt: '2027-01-01T00:00:00.000Z',
  models: [{ model: 'gpt-6-luna', usedCents: 43 }],
};
const context = { type: 'context', topic: 'chat-context',
  data: { memberId: 'alice', assistantId: 'personal-alice' } };

function acceptsOptionalBudget(): void {
  expect(serverMessageSchema.parse(context)).toEqual(context);
  const current = { ...context, budget };
  expect(serverMessageSchema.parse(current)).toEqual(current);
  const subscription = { type: 'subscribe', topic: 'chat-context', budget: true };
  expect(chatContextSubscribeSchema.parse(subscription)).toEqual(subscription);
}
it('keeps old context messages readable and permits an optional private budget summary',
  acceptsOptionalBudget);

const invalid = [
  { ...budget, limitCents: -1 }, { ...budget, usedCents: 0.5 },
  { ...budget, leftCents: -1 }, { ...budget, resetAt: 'tomorrow' },
  { ...budget, requesterId: 'bob' }, { ...budget, reservations: [] },
  { ...budget, models: [{ model: 'gpt-6-luna', usedCents: -1 }] },
];
function refusesInvalidBudget(input: typeof invalid[number]): void {
  expect(memberBudgetSchema.safeParse(input).success).toBe(false);
}
it.each(invalid)('refuses malformed money or additional spending detail: %j', refusesInvalidBudget);
