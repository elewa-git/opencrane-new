import { assert, it } from 'vitest';
import { memberBudgetSchema } from '@opencrane/protocol-models-budgets/member';
import { chatContextSubscribeSchema } from '../src/chat-context.ts';
import { chatMessageSchema, privateOutputClearedSchema, privateReplySchema } from '../src/chat.ts';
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

const notice = {
  version: 1, topic: 'conversation', type: 'budget_stop',
  conversationId: 'conversation', turnId: 'turn', position: 12, generation: 1,
};

function acceptsNotification()
{
  assert.deepEqual(chatMessageSchema.parse(notice), notice);
  assert.deepEqual(serverMessageSchema.parse(notice), notice);
}
it('accepts the typed stop notification in the shared server protocol', acceptsNotification);

const invalidStops = [
  { ...notice, turnId: undefined }, { ...notice, turnId: '' },
  { ...notice, stopId: 'private' }, { ...notice, limitCents: 10 },
  { ...notice, row: { id: 'row', position: 12, type: 'conversation.closed',
    time: '2026-10-01T00:00:00Z', data: {} } },
  { ...notice, computerState: 'ready' }, { ...notice, computerRecovered: true },
  { ...notice, computerLostAt: '2026-10-01T00:00:00Z' },
  { ...notice, position: -1 }, { ...notice, generation: 0.5 },
];

function rejectsNotification(value: typeof invalidStops[number])
{
  assert.isFalse(serverMessageSchema.safeParse(value).success);
}
it.each(invalidStops)('refuses a malformed or expanded notification: %j', rejectsNotification);

const frame = {
  version: 1, topic: 'conversation', type: 'private_output_cleared',
  conversationId: 'chat', turnId: 'turn', threadId: 'thread', generation: 1,
  inputGeneration: 'input',
};

function strictIdentity()
{
  assert.deepEqual(privateOutputClearedSchema.parse(frame), frame);
  const extraFields = ['data', 'text', 'position', 'requesterId', 'token'];
  for (const name of extraFields)
  {
    const extra = { ...frame, [name]: 'refused' };
    assert.isFalse(privateOutputClearedSchema.safeParse(extra).success);
  }
  for (const name of ['conversationId', 'turnId', 'threadId', 'inputGeneration'])
  {
    const missing = { ...frame, [name]: undefined };
    assert.isFalse(privateOutputClearedSchema.safeParse(missing).success);
  }
  const invalidGeneration = { ...frame, generation: 0 };
  assert.isFalse(privateOutputClearedSchema.safeParse(invalidGeneration).success);
  const reply = { ...frame, type: 'private_reply', data: { text: 'fixture', turnId: 'turn' } };
  assert.isTrue(privateReplySchema.safeParse(reply).success);
  assert.isTrue(serverMessageSchema.safeParse(reply).success);
  assert.isTrue(serverMessageSchema.safeParse(frame).success);
}
it('accepts only the complete payload-free clearance identity and admits live frames on the socket',
  strictIdentity);
