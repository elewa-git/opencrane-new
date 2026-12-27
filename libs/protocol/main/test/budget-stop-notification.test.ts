import { assert, it } from 'vitest';
import { chatMessageSchema } from '../src/chat.ts';
import { serverMessageSchema } from '../src/messages.ts';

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
