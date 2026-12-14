import { afterEach, expect, it, vi } from 'vitest';
import { totals } from '@opencrane/models';
import { readModelEvents } from '@opencrane/models/testing/private-chat';
import { ChatConflict } from '../src/chat/commands.ts';
import { BudgetAdmissionRejected } from '../src/chat/turns.ts';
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
  const history = await personal.complete(reply.body);
  expect(history).toContainEqual(expect.objectContaining({ text: 'Hello from your computer.' }));
  expect(JSON.stringify(history)).not.toContain(selected);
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

it('refuses a queued turn after reconnection without renewing the replacement or charging the organisation',
  async () => {
    const { actor, bob, select, send, connect, refresh, responses } = await privatePlanChats();
    const selected = await select(bob, 'waiting');
    const queued = await send(bob, 'waiting', selected);
    await connect();
    const resumed = await send(bob, 'waiting', selected);
    const reply = await resumed.respond();
    expect(reply.status).toBe(403);
    expect(JSON.parse(reply.body)).toEqual({ status: 'stale' });
    expect((await queued.authorise()).status).toBe(403);
    expect(actor.state.reservations).toEqual([]);
    expect(actor.state.dispatches).toEqual([]);
    expect(responses.mock.calls.length).toBe(0);
    expect(refresh.mock.calls.length).toBe(0);
  });

it('keeps the saved payer on retry and refuses a paid request before personal dispatch', async () => {
  const { actor, bob, select, send } = await privatePlanChats();
  const selected = await select(bob, 'pinned');
  const turn = await send(bob, 'pinned', selected);
  await expect(send(bob, 'pinned')).rejects.toThrow(ChatConflict);
  expect((await turn.authorise()).status).toBe(403);
  expect(actor.state.reservations).toEqual([]);
  expect(actor.state.dispatches).toEqual([]);
});

it('refuses a saved reference copied to a different message', async () => {
  const { actor, bob, select, send, refresh, responses } = await privatePlanChats();
  const selected = await select(bob, 'original');
  const other = await send(bob, 'different', selected);
  expect((await other.respond()).status).toBe(403);
  expect((await other.authorise()).status).toBe(403);
  expect(refresh.mock.calls.length).toBe(0);
  expect(responses.mock.calls.length).toBe(0);
  expect(actor.state.dispatches).toEqual([]);
  expect(actor.state.reservations).toEqual([]);
});

it('respects model access withdrawal before renewing a saved personal turn', async () => {
  const { actor, bob, select, send, permissions, refresh, responses } = await privatePlanChats();
  const selected = await select(bob, 'access');
  const turn = await send(bob, 'access', selected);
  permissions.mockResolvedValue({ allowed: false, status: 'ok' });
  expect((await turn.respond()).status).toBe(403);
  expect(refresh.mock.calls.length).toBe(0);
  expect(responses.mock.calls.length).toBe(0);
  expect(actor.state.dispatches).toEqual([]);
  expect(actor.state.reservations).toEqual([]);
});

it('keeps an administrative stop in force for a personal turn', async () => {
  const { actor, bob, select, send, responses } = await privatePlanChats();
  const selected = await select(bob, 'stopped');
  await actor.configure({ scope: 'global', ceilingCents: 0, setBy: 'admin' });
  await expect(send(bob, 'stopped', selected)).rejects.toThrow(BudgetAdmissionRejected);
  expect(responses.mock.calls.length).toBe(0);
  expect(actor.state.dispatches).toEqual([]);
});
