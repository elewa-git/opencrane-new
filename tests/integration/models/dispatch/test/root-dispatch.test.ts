import { expect, it, onTestFinished, vi } from 'vitest';
import { parseEventByType } from '@opencrane/events/parse';
import { BudgetActor } from '@opencrane/budgets-actor';
import { priceTableId } from '@opencrane/models-pricing';
import { envelope } from '@opencrane/event-store/model-event';
import { history } from '@opencrane/event-store/event-history';
import { rootTotals } from '@opencrane/budgets-root/allowance';
import { fixture } from '@opencrane/models-runtime-fixture';

type Fixture = Awaited<ReturnType<typeof fixture>>;
const binding = { requesterId: 'alice', conversationId: 'conversation', turnId: 'turn',
  threadId: 'thread', assistantId: 'assistant', computerId: 'computer', generation: 1,
  payingGroupId: 'personal-default', allowanceCents: 1000 };
const call = { requesterId: 'alice', conversationId: 'conversation', turnId: 'turn',
  threadId: 'thread', assistantId: 'assistant', computerId: 'computer', generation: 1,
  payingGroupId: 'personal-default', model: 'gpt-6-luna', priceTableId,
  contextDigest: '0'.repeat(64) };
async function fresh() {}
async function setup() {
  const context = await fixture();
  const close = context.close.bind(context);
  onTestFinished(close);
  return context;
}
async function stop(context: Fixture, rootId: string) {
  const subject = 'conversation-conversation';
  const payload = { conversationId: 'conversation', turnId: 'turn', requestedBy: 'alice' };
  await context.append(subject, 'agent.turn_stop_requested', payload);
  const position = await context.nats.store.head(subject);
  await context.actor.stopRoot(rootId, 'requester_stop', subject, position);
}
function dispatch(reservationId: string, rootId: string) {
  return { callId: reservationId, decisionId: 'decision', bodyDigest: '1'.repeat(64),
    reservationId, modelCall: call, rootId };
}
async function settle(context: Fixture, reservationId: string, settledCents: number) {
  const payload = { reservationId, permitId: reservationId, settledCents,
    outcome: 'settled', resolvedBy: 'owner', evidence: [{ kind: 'provider_receipt',
      reference: 'receipt', digest: '0'.repeat(64), amountCents: settledCents }] };
  const saved = envelope('test', `effect-${reservationId}`, 'effect.resolved', payload);
  const event = { ...saved, principal: { kind: 'human' as const, id: 'owner' } };
  await context.actor.settle(event);
}
async function counts(context: Fixture, type: string) {
  const rows = await history(context.nats.store, 'budget-test', 'test');
  function matches(row: (typeof rows)[number]) { return row.event.type === type; }
  return rows.filter(matches).length;
}
async function grantsRootedModel() {
  const context = await setup();
  const root = await context.actor.setRootAllowance(binding);
  expect((await context.call()).status).toBe(200);
  expect(context.received()).toBe(1);
  expect(context.actor.state.reservations[0]?.rootId).toBe(root.rootId);
  expect(context.actor.state.dispatches[0]?.rootId).toBe(root.rootId);
  await context.settled();
  expect(rootTotals(context.actor.state, root.rootId)).toMatchObject({
    settledCents: 1, heldCents: 0 });
  await stop(context, root.rootId);
  expect((await context.call()).status).toBe(403);
  expect(context.received()).toBe(1);
  expect(await counts(context, 'budget.reserved')).toBe(1);
}
it('finds the verified turn root at model grant and saves it at dispatch', grantsRootedModel);

async function explainsExhaustedBudget(scope: 'run' | 'assistant') {
  const context = await setup();
  const root = await context.actor.setRootAllowance({
    ...binding, allowanceCents: scope === 'run' ? 1 : 1000 });
  if (scope === 'assistant') {
    await context.actor.configure({ scope, scopeId: binding.assistantId,
      ceilingCents: 1, setBy: 'alice' });
  }
  const first = await context.actor.beginCall(call, fresh, undefined, root.rootId);
  await settle(context, first, 2);
  const reply = await context.call();
  expect(reply.status).toBe(402);
  const message = scope === 'run' ? 'This run has reached its spending limit.' :
    'Assistant spending cap reached';
  expect(reply.text).toContain(message);
  expect(context.received()).toBe(0);
  expect(context.actor.state.dispatches).toHaveLength(0);
  expect(context.actor.state.reservations).toHaveLength(1);
}
it.each(['run', 'assistant'] as const)(
  'explains the exhausted %s budget without sending a new model request', explainsExhaustedBudget);

async function stopsBetweenDecisionAndAdmission() {
  const context = await setup();
  const root = await context.actor.setRootAllowance(binding);
  const append = context.nats.store.append.bind(context.nats.store);
  async function stopAfterAllow(command: Parameters<typeof append>[0]) {
    const result = await append(command);
    const parsed = parseEventByType(command.event);
    if (parsed.success && parsed.event.type === 'decision.recorded') {
      await stop(context, root.rootId);
    }
    return result;
  }
  const writer = vi.spyOn(context.nats.store, 'append');
  writer.mockImplementation(stopAfterAllow);
  try {
    expect((await context.call()).status).toBe(503);
  } finally {
    writer.mockRestore();
  }
  expect(context.received()).toBe(0);
  expect(root.stop?.reason).toBe('requester_stop');
  expect(await counts(context, 'budget.reserved')).toBe(1);
  expect(await counts(context, 'budget.call_dispatch_admitted')).toBe(0);
  expect(context.actor.state.reservations[0]).toMatchObject({ settledCents: 0 });
  expect(rootTotals(context.actor.state, root.rootId).heldCents).toBe(0);
}
it('closes an unsent model call when Stop follows its allow decision',
  stopsBetweenDecisionAndAdmission);

async function blocksPendingCall() {
  const context = await setup();
  const root = await context.actor.setRootAllowance(binding);
  const first = await context.actor.beginCall(call, fresh, undefined, root.rootId);
  const pending = await context.actor.beginCall(call, fresh, undefined, root.rootId);
  await settle(context, first, 1001);
  let refreshed = false;
  function confirmAccess() {
    refreshed = true;
    return Promise.resolve();
  }
  await expect(context.actor.admitDispatch(dispatch(pending, root.rootId), confirmAccess))
    .rejects.toMatchObject({ reason: 'allowance_exhausted' });
  expect(refreshed).toBe(true);
  expect(root.stop).toBeUndefined();
  expect(context.actor.state.reservations[1]?.settledCents).toBe(0);
  expect(context.received()).toBe(0);
  expect(await counts(context, 'budget.call_dispatch_admitted')).toBe(0);
  expect(rootTotals(context.actor.state, root.rootId)).toEqual({
    settledCents: 1001, heldCents: 0, availableCents: 0 });
  const toolCall = { ...call, model: 'mcp-zero-cost' };
  await context.actor.checkBudget(toolCall, fresh, root.position, root.rootId);
}
it('checks actual spend at dispatch and lets free tools finish after an overrun', blocksPendingCall);

async function stopsToolsAtGrant() {
  const context = await setup();
  const root = await context.actor.setRootAllowance(binding);
  await stop(context, root.rootId);
  const toolCall = { ...call, model: 'mcp-zero-cost' };
  const before = await context.nats.store.head();
  await expect(context.actor.checkBudget(toolCall, fresh, root.position, root.rootId))
    .rejects.toThrow('Root budget refused');
  expect(await context.nats.store.head()).toBe(before);
}
it('refuses a stopped root at the zero-cost grant check without appending', stopsToolsAtGrant);

async function refusesChangedRoot() {
  const context = await setup();
  const root = await context.actor.setRootAllowance(binding);
  const held = await context.actor.beginCall(call, fresh, undefined, root.rootId);
  const before = await context.nats.store.head();
  await expect(context.actor.admitDispatch(dispatch(held, 'another-root'), fresh))
    .rejects.toThrow('Reservation binding changed');
  expect(await context.nats.store.head()).toBe(before);
  expect(rootTotals(context.actor.state, root.rootId).heldCents).toBe(0);
}
it('refuses a different dispatch root without releasing or appending', refusesChangedRoot);

async function settlesLateOnce() {
  const context = await setup();
  const root = await context.actor.setRootAllowance(binding);
  const first = await context.actor.beginCall(call, fresh, undefined, root.rootId);
  await settle(context, first, 240);
  context.usage(3_680_000, 0, 0);
  expect((await context.call()).status).toBe(200);
  expect(context.received()).toBe(1);
  await stop(context, root.rootId);
  expect(rootTotals(context.actor.state, root.rootId)).toMatchObject({
    settledCents: 240, heldCents: 0 });
  const beforeRetry = await context.nats.store.head();
  const admission = context.actor.state.dispatches[0]!;
  await expect(context.actor.admitDispatch(admission, fresh)).rejects.toThrow('already admitted');
  expect(await context.nats.store.head()).toBe(beforeRetry);
  expect(rootTotals(context.actor.state, root.rootId).heldCents).toBe(0);
  await context.settled();
  const before = await context.nats.store.head();
  await context.settled();
  expect(await context.nats.store.head()).toBe(before);
  const recovered = new BudgetActor(context.nats.store, 'test', context.actor.now);
  await recovered.start();
  // Usage was 69.92 cents. The remaining fraction is still available for another call.
  expect(rootTotals(recovered.state, root.rootId)).toEqual({
    settledCents: 310, heldCents: 0, availableCents: 691 });
  expect(recovered.state.reservations[1]?.call).toMatchObject({
    priceTableId, payingGroupId: 'personal-default' });
  expect(recovered.state.roots[0]?.stop?.reason).toBe('requester_stop');
}
it('settles late duplicated usage once after Stop and restart at the original tariff and payer',
  settlesLateOnce);

async function sendsUnaffectedTurns() {
  const context = await setup();
  const stopped = await context.actor.setRootAllowance(binding);
  await stop(context, stopped.rootId);
  for (const turnId of ['other-root', 'non-root']) {
    const turn = { assistantId: 'assistant', computerId: 'computer',
      conversationId: 'conversation', turnId, threadId: turnId, requesterId: 'alice',
      task: 'chat_turn', payingGroupId: 'personal-default' };
    await context.append('computer-assistant', 'computer.turn_started', turn);
    const started = { conversationId: 'conversation', assistantId: 'assistant', turnId };
    await context.append('conversation-conversation', 'agent.turn_started', started);
    if (turnId === 'other-root') {
      const otherBinding = { ...binding, turnId, threadId: turnId };
      await context.actor.setRootAllowance(otherBinding);
    }
    const claims = { ...context.t, turn: turnId, thread: turnId };
    const token = await context.sign(claims, 'decision-service');
    const headers = { 'x-turn-token': token, 'session-id': turnId };
    expect((await context.call(headers)).status).toBe(200);
  }
  expect(context.received()).toBe(2);
  expect(context.actor.state.dispatches).toHaveLength(2);
  expect(stopped.stop?.reason).toBe('requester_stop');
}
it('lets another root and a non-root turn send after Stop on the same computer',
  sendsUnaffectedTurns);

async function stopsAtCurrentCeiling() {
  const context = await setup();
  const root = await context.actor.setRootAllowance(binding);
  const held = await context.actor.beginCall(call, fresh, undefined, root.rootId);
  const otherCall = { ...call, turnId: 'other' };
  const spent = await context.actor.beginCall(otherCall);
  await settle(context, spent, 2001);
  expect(context.actor.state.stops).toHaveLength(0);
  await expect(context.actor.admitDispatch(dispatch(held, root.rootId), fresh))
    .rejects.toThrow('Root budget refused');
  expect(root.stop?.reason).toBe('ceiling_stop');
  expect(context.actor.state.reservations[0]?.settledCents).toBe(0);
  expect(context.actor.state.dispatches).toHaveLength(0);
  expect(context.received()).toBe(0);
  expect(await counts(context, 'budget.exhausted')).toBe(1);
  expect(await counts(context, 'budget.root_stopped')).toBe(1);
}
it('stops the root and closes an unsent call when late spend exhausts a current ceiling',
  stopsAtCurrentCeiling);
