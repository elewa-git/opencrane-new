import { afterEach, expect, it, vi } from 'vitest';
import { totals } from '@opencrane/models';
import { readModelEvents } from '@opencrane/models/testing/private-chat';
import { privatePlanChats } from './support/private-plan-chats.ts';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it('answers a saved personal message at the monthly cap and refuses the next paid turn', async () => {
  const { actor, alice, bob, select, send } = await privatePlanChats();
  const paid = await send(alice, 'first');
  const permit = await paid.authorise();
  expect(permit.status).toBe(200);
  const reservation = permit.headers['x-reservation-id'];
  if (typeof reservation !== 'string') throw new Error('Missing organisation reservation');
  await actor.effect(reservation, { inputTokens: 90_000, outputTokens: 2000 });
  await actor.settleRecorded(reservation, reservation + ':effect.observed');
  const before = totals(actor.state, actor.now());
  expect(before.monthCents).toBe(19);

  const selected = await select(bob, 'personal');
  const personal = await send(bob, 'personal', selected);
  const reply = await personal.respond();
  expect(reply.status).toBe(200);
  expect(reply.headers['x-opencrane-payer']).toBe('chatgpt');
  expect(reply.headers['x-reservation-id']).toBeUndefined();
  expect(readModelEvents(reply.body)).toContainEqual({
    type: 'response.output_text.delta', delta: 'Hello from your computer.',
  });
  const next = await send(alice, 'second');
  expect((await next.authorise()).status).toBe(402);
  expect(actor.state.reservations).toMatchObject([{ id: reservation, call: { requesterId: 'alice' } }]);
  expect(actor.state.dispatches).toMatchObject([
    { reservationId: reservation, modelCall: { requesterId: 'alice', turnId: 'first' } },
    { modelCall: { requesterId: 'bob', turnId: 'personal', model: 'chatgpt-plan',
      payingGroupId: 'sales' } },
  ]);
  expect(totals(actor.state, actor.now())).toEqual(before);
});
