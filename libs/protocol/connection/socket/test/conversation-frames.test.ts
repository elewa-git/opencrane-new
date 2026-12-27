import { assert, expect, it } from 'vitest';
import { memberBudgetSchema } from '@opencrane/protocol-models-budgets/member';
import { chatContextSubscribeSchema } from '../src/chat-context.ts';
import { chatMessageSchema, privateOutputClearedSchema, privateReplySchema } from '@opencrane/protocol-chat-feed';
import { serverMessageSchema } from '../src/messages.ts';

/** Check the wire names independently of the application. */
const frameExample = {
  Context: 'context',
  Subscribe: 'subscribe',
  BudgetStop: 'budget_stop',
  Closed: 'conversation.closed',
  Ready: 'ready',
  Clearance: 'private_output_cleared',
  PrivateReply: 'private_reply',
} as const;

const budget = {
  limitCents: 2000, usedCents: 43, leftCents: 1957, resetAt: '2027-01-01T00:00:00.000Z',
  models: [{ model: 'gpt-6-luna', usedCents: 43 }],
};
const context = {
  type: frameExample.Context, topic: 'chat-context',
  data: { memberId: 'alice', assistantId: 'personal-alice' },
};

function acceptsOptionalBudget()
{
  const original = expect(serverMessageSchema.parse(context));
  original.toEqual(context);
  const current = { ...context, budget };
  const updated = expect(serverMessageSchema.parse(current));
  updated.toEqual(current);
  const subscription = { type: frameExample.Subscribe, topic: 'chat-context', budget: true };
  const requested = expect(chatContextSubscribeSchema.parse(subscription));
  requested.toEqual(subscription);
}
it('keeps old context messages readable and permits an optional private budget summary',
  acceptsOptionalBudget);

/** Let the signed-in session choose the member and assistant for every subscription. */
function restrictsContextSubscription()
{
  const subscription = { type: frameExample.Subscribe, topic: 'chat-context' };
  const result = chatContextSubscribeSchema.parse(subscription);
  const original = expect(result);
  original.toEqual(subscription);

  const attempts = [
    { ...subscription, memberId: 'bob' },
    { ...subscription, assistantId: 'personal-bob' },
    { ...subscription, budget: false },
    { ...subscription, budget },
  ];
  for (const attempt of attempts)
  {
    const checked = chatContextSubscribeSchema.safeParse(attempt);
    assert.isFalse(checked.success);
  }
}
it('accepts a plain context subscription but rejects identity and budget overrides',
  restrictsContextSubscription);

/** Keep private spending fields inside the checked budget summary. */
function restrictsContextReply()
{
  const reply = { ...context, budget, limitCents: 25 };
  const result = serverMessageSchema.safeParse(reply);
  assert.isFalse(result.success);
}
it('rejects an extra spending limit on the live context reply', restrictsContextReply);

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
  version: 1, topic: 'conversation', type: frameExample.BudgetStop,
  conversationId: 'conversation', turnId: 'turn', position: 12, generation: 1,
};

function acceptsNotification()
{
  const chatNotice = expect(chatMessageSchema.parse(notice));
  chatNotice.toEqual(notice);
  const serverNotice = expect(serverMessageSchema.parse(notice));
  serverNotice.toEqual(notice);
}
it('accepts the typed stop notification in the shared server protocol', acceptsNotification);

const invalidStops = [
  { ...notice, turnId: undefined }, { ...notice, turnId: '' },
  { ...notice, stopId: 'private' }, { ...notice, limitCents: 10 },
  { ...notice, row: { id: 'row', position: 12, type: frameExample.Closed,
    time: '2026-10-01T00:00:00Z', data: {} } },
  { ...notice, computerState: frameExample.Ready }, { ...notice, computerRecovered: true },
  { ...notice, computerLostAt: '2026-10-01T00:00:00Z' },
  { ...notice, position: -1 }, { ...notice, generation: 0.5 },
];

function rejectsNotification(value: typeof invalidStops[number])
{
  assert.isFalse(serverMessageSchema.safeParse(value).success);
}
it.each(invalidStops)('refuses a malformed or expanded notification: %j', rejectsNotification);

const frame = {
  version: 1, topic: 'conversation', type: frameExample.Clearance,
  conversationId: 'chat', turnId: 'turn', threadId: 'thread', generation: 1,
  inputGeneration: 'input',
};

function strictIdentity()
{
  const clearance = expect(privateOutputClearedSchema.parse(frame));
  clearance.toEqual(frame);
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
  const reply = { ...frame, type: frameExample.PrivateReply, data: { text: 'fixture', turnId: 'turn' } };
  assert.isTrue(privateReplySchema.safeParse(reply).success);
  assert.isTrue(serverMessageSchema.safeParse(reply).success);
  assert.isTrue(serverMessageSchema.safeParse(frame).success);
}
it('accepts only the complete payload-free clearance identity and admits live frames on the socket',
  strictIdentity);
