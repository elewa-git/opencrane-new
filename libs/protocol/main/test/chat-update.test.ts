import { expect, it } from 'vitest';
import { chatMessageSchema, chatUpdateKind } from '../src/index.ts';

function checksOrdinaryUpdates()
{
  expect(chatUpdateKind).toEqual({
    event: 'event', ready: 'ready', resync: 'resync', refused: 'refused',
  });
  const message = {
    version: 1, topic: 'conversation', conversationId: 'draft', position: 3, generation: 2,
  };
  for (const type of Object.values(chatUpdateKind))
  {
    const frame = { ...message, type };
    expect(chatMessageSchema.parse(frame)).toEqual(frame);
  }
  const notice = { ...message, type: 'budget_stop' };
  expect(chatMessageSchema.safeParse(notice).success).toBe(false);
  expect(chatMessageSchema.safeParse({ ...notice, turnId: 'turn' }).success).toBe(true);
}

it('names the ordinary chat updates and keeps the budget stop tied to its turn', checksOrdinaryUpdates);
