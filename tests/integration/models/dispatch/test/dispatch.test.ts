import { z } from 'zod';
import { afterEach, expect, it, onTestFinished, vi } from 'vitest';
import { parseEventByType } from '@opencrane/events/parse';
import { natsFixture } from '@opencrane/nats-broker-fixture';
import { BudgetActor } from '@opencrane/budgets-actor';
import { totals } from '@opencrane/budgets-replay/totals';
import { priceTableId } from '@opencrane/models-pricing';
import { history } from '@opencrane/event-store/event-history';
import { fixture } from '@opencrane/models-runtime-fixture';

const call = {
  requestId: 'request', model: 'gpt-6-luna', priceTableId,
  computerId: 'computer', assistantId: 'assistant', requesterId: 'alice',
  conversationId: 'conversation', turnId: 'turn', threadId: 'thread',
  payingGroupId: 'group', contextDigest: '0'.repeat(64),
};
function admission(reservationId: string) {
  return { callId: 'request', decisionId: 'decision', bodyDigest: '1'.repeat(64),
    reservationId, modelCall: call };
}
async function fresh() {}
function restoreMocks() {
  vi.restoreAllMocks();
}
afterEach(restoreMocks);

async function blocksQueuedCall() {
  const setup = await fixture();
  const close = setup.close.bind(setup);
  onTestFinished(close);
  await setup.actor.configure({ scope: 'global', ceilingCents: 1, setBy: 'alice' });
  const earlier = await setup.actor.beginCall({ ...call, turnId: 'earlier', requestId: undefined });
  await setup.actor.effect(earlier, { inputTokens: 110_000, outputTokens: 0 });
  const rows = await history(setup.nats.store, 'effect-' + earlier, 'test');
  const append = setup.nats.store.append.bind(setup.nats.store);
  let exhausted = false;
  async function exhaustAfterAudit(command: Parameters<typeof append>[0]) {
    const result = await append(command);
    const parsed = parseEventByType(command.event);
    if (parsed.success && parsed.event.type === 'decision.recorded' && !exhausted) {
      exhausted = true;
      await setup.actor.settleRecorded(earlier, rows[0]!.event.id);
    }
    return result;
  }
  const writer = vi.spyOn(setup.nats.store, 'append');
  writer.mockImplementation(exhaustAfterAudit);
  const blocked = await setup.call();
  expect(blocked.status, blocked.text).toBe(402);
  expect(blocked.text).toContain('Silo spending cap reached');
  expect(exhausted).toBe(true);
  expect(setup.received()).toBe(0);
  setup.advance();
  await setup.actor.expire();
  expect(setup.actor.state.reservations[1]?.settledCents).toBe(0);
}

it('returns a budget refusal when usage reaches the limit between decision and dispatch',
  blocksQueuedCall);

async function stopsAfterHandoff() {
  const setup = await fixture();
  const close = setup.close.bind(setup);
  onTestFinished(close);
  const admit = setup.actor.admitDispatch.bind(setup.actor);
  async function stopBeforeReply(...args: Parameters<typeof admit>) {
    await admit(...args);
    const limit = { scope: 'global', ceilingCents: 0, setBy: 'alice' };
    await setup.actor.configure(limit);
  }
  const sender = vi.spyOn(setup.actor, 'admitDispatch');
  sender.mockImplementation(stopBeforeReply);
  expect((await setup.call()).status).toBe(200);
  expect(setup.received()).toBe(1);
  const rows = await history(setup.nats.store, 'budget-test', 'test');
  function isAdmission(row: (typeof rows)[number]) {
    return row.event.type === 'budget.call_dispatch_admitted';
  }
  expect(rows.filter(isAdmission)).toHaveLength(1);
}

it('sends once when exhaustion follows the successful final gate', stopsAfterHandoff);

async function keepsLostGateHold() {
  const setup = await fixture();
  const close = setup.close.bind(setup);
  onTestFinished(close);
  const append = setup.nats.store.append.bind(setup.nats.store);
  async function loseReply(command: Parameters<typeof append>[0]) {
    const result = await append(command);
    const parsed = parseEventByType(command.event);
    if (parsed.success && parsed.event.type === 'budget.call_dispatch_admitted') {
      return { status: 'unavailable' as const, cause: new Error('Lost admission reply') };
    }
    return result;
  }
  const writer = vi.spyOn(setup.nats.store, 'append');
  writer.mockImplementation(loseReply);
  expect((await setup.call()).status).toBe(503);
  expect(setup.received()).toBe(0);
  writer.mockRestore();
  setup.advance();
  const recovered = new BudgetActor(setup.nats.store, 'test', setup.actor.now);
  await recovered.start();
  await recovered.expire();
  expect(totals(recovered.state, recovered.now()).reservedCents).toBe(0);
  const saved = recovered.state.dispatches[0]!;
  await expect(recovered.admitDispatch(saved, fresh)).rejects.toThrow('already admitted');
  await expect(recovered.releaseUndispatched(saved.reservationId!))
    .rejects.toThrow('may have been dispatched');
  expect(setup.received()).toBe(0);
}

it('keeps a lost gate reply held after replay and gives a duplicate no send permission',
  keepsLostGateHold);

async function ordersExpiry(first: 'expiry' | 'dispatch') {
  const nats = await natsFixture();
  let clock = new Date('2026-10-10T12:00:00Z');
  function now() {
    return clock;
  }
  const actor = new BudgetActor(nats.store, 'test', now);
  try {
    await actor.start(10, 10, 'group');
    const reservationId = await actor.beginCall(call);
    const input = admission(reservationId);
    if (first === 'dispatch') {
      await actor.admitDispatch(input, fresh);
    }
    clock = new Date(clock.getTime() + 181_000);
    await actor.expire();
    if (first === 'expiry') {
      await expect(actor.admitDispatch(input, fresh)).rejects.toThrow('no longer open');
      expect(totals(actor.state, clock).reservedCents).toBe(0);
    } else {
      await expect(actor.admitDispatch(input, fresh)).rejects.toThrow('already admitted');
      expect(totals(actor.state, clock).reservedCents).toBe(0);
    }
  } finally {
    await nats.close();
  }
}
it.each(['expiry', 'dispatch'] as const)('orders %s before the other operation', ordersExpiry);

async function refusesUnknownReservation() {
  const nats = await natsFixture();
  const close = nats.close.bind(nats);
  onTestFinished(close);
  const actor = new BudgetActor(nats.store, 'test');
  await actor.start(10, 10, 'group');
  await expect(actor.admitDispatch(admission('missing'), fresh))
    .rejects.toThrow('no longer open');
  expect(actor.state.dispatches).toEqual([]);
  expect(actor.state.reservations).toEqual([]);
}
it('refuses an unknown reservation without needing a settled hold', refusesUnknownReservation);

async function refusesIndependentDuplicate(key: 'call' | 'hold') {
  const nats = await natsFixture();
  const close = nats.close.bind(nats);
  onTestFinished(close);
  const actor = new BudgetActor(nats.store, 'test');
  await actor.start(10, 10, 'group');
  const modelCall = { ...call, requestId: undefined };
  const firstHold = await actor.beginCall(modelCall);
  const first = { ...admission(firstHold), modelCall };
  await actor.admitDispatch(first, fresh);
  let duplicate = { ...first, callId: 'different-call' };
  if (key === 'call') {
    const secondHold = await actor.beginCall(modelCall);
    duplicate = { ...first, reservationId: secondHold };
  }
  await expect(actor.admitDispatch(duplicate, fresh)).rejects.toThrow('already admitted');
  expect(actor.state.dispatches).toHaveLength(1);
}
it.each(['call', 'hold'] as const)('refuses the duplicate %s key independently',
  refusesIndependentDuplicate);

async function refusesCurrentCapacity(accessRevoked: boolean) {
  const nats = await natsFixture();
  const close = nats.close.bind(nats);
  onTestFinished(close);
  const actor = new BudgetActor(nats.store, 'test');
  await actor.start(10, 10, 'group');
  const held = await actor.beginCall(call);
  const otherCall = { ...call, requestId: undefined, turnId: 'other-turn' };
  const charged = await actor.beginCall(otherCall);
  await actor.effect(charged, { inputTokens: 1_000_000, outputTokens: 0 });
  const effects = await history(nats.store, `effect-${charged}`, 'test');
  await actor.settleRecorded(charged, effects[0]!.event.id);
  expect(totals(actor.state)).toMatchObject({ reservedCents: 0, monthCents: 19 });
  expect(actor.state.stops).toEqual([]);
  const before = await nats.store.head('budget-test');
  let accessChecked = false;
  function currentAccess() {
    accessChecked = true;
    if (accessRevoked) {
      return Promise.reject(new Error('Access revoked'));
    }
    return Promise.resolve();
  }
  let reason = 'spending cap';
  if (accessRevoked) {
    reason = 'Access revoked';
  }
  await expect(actor.admitDispatch(admission(held), currentAccess)).rejects.toThrow(reason);
  expect(accessChecked).toBe(true);
  expect(actor.state.dispatches).toEqual([]);
  expect(totals(actor.state)).toMatchObject({ reservedCents: 0, monthCents: 19 });
  if (accessRevoked) {
    expect(await nats.store.head('budget-test')).toBe(before);
    expect(actor.state.stops).toEqual([]);
  } else {
    expect(actor.state.stops).toHaveLength(1);
    expect(actor.state.stoppedWork).toEqual([
      { conversationId: 'conversation', turnId: 'turn', stopId: actor.state.stops[0]!.id },
    ]);
  }
}
it.each([false, true])('checks capacity before admission without a saved stop (revoked: %s)',
  refusesCurrentCapacity);

async function closesExpiredLegacyModelHold() {
  const setup = await fixture();
  const close = setup.close.bind(setup);
  onTestFinished(close);
  const append = setup.nats.store.append.bind(setup.nats.store);
  let expired = false;
  async function expireLegacyAfterAudit(command: Parameters<typeof append>[0]) {
    const parsed = parseEventByType(command.event);
    if (parsed.success && parsed.event.type === 'budget.reserved') {
      const legacy = z.record(z.string(), z.unknown()).parse(parsed.event.data);
      delete legacy['dispatchGate'];
      if (typeof command.event !== 'object' || command.event === null) {
        throw new Error('Missing reservation event fixture');
      }
      Reflect.set(command.event, 'data', legacy);
    }
    const result = await append(command);
    if (parsed.success && parsed.event.type === 'decision.recorded' && !expired) {
      expired = true;
      expect(setup.actor.state.reservations[0]?.dispatchGate).toBeUndefined();
      setup.advance();
      await setup.actor.expire();
    }
    return result;
  }
  const writer = vi.spyOn(setup.nats.store, 'append');
  writer.mockImplementation(expireLegacyAfterAudit);
  expect((await setup.call()).status).toBe(503);
  expect(expired).toBe(true);
  expect(setup.received()).toBe(0);
  writer.mockRestore();
  const reservation = setup.actor.state.reservations[0]!;
  expect(reservation.settledCents).toBeUndefined();
  const beforeExpiry = new Date(reservation.time);
  function replayClock() {
    return beforeExpiry;
  }
  const recovered = new BudgetActor(setup.nats.store, 'test', replayClock);
  await recovered.start();
  const input = { ...admission(reservation.id), callId: reservation.call.requestId!,
    modelCall: reservation.call };
  await expect(recovered.admitDispatch(input, fresh)).rejects.toThrow('no longer open');
  expect(totals(recovered.state, replayClock()).reservedCents).toBe(0);
  expect(recovered.state.dispatches).toEqual([]);
  expect(setup.received()).toBe(0);
}
it('closes an expired legacy model hold before admission and after replay with an earlier clock',
  closesExpiredLegacyModelHold);

async function startsAccessAfterQueue(expireAccess: boolean) {
  const nats = await natsFixture();
  onTestFinished(nats.close.bind(nats));
  const actor = new BudgetActor(nats.store, 'test');
  await actor.start(100, 100, 'group');
  const firstCall = { ...call, requestId: 'first', turnId: 'first' };
  const secondCall = { ...call, requestId: 'second', turnId: 'second' };
  const firstHold = await actor.beginCall(firstCall);
  const secondHold = await actor.beginCall(secondCall);
  const entered = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  const realNow = performance.now.bind(performance);
  let elapsed = 0;
  function now() {
    return realNow() + elapsed;
  }
  const clock = vi.spyOn(performance, 'now');
  clock.mockImplementation(now);
  async function holdAccess() {
    entered.resolve();
    await release.promise;
  }
  function advanceAccess() {
    if (expireAccess) elapsed += 2001;
    return Promise.resolve();
  }
  const queueDeadline = performance.now() + 30_000;
  const first = { ...admission(firstHold), callId: 'first', modelCall: firstCall };
  const second = { ...admission(secondHold), callId: 'second', modelCall: secondCall };
  const blocked = actor.admitDispatch(first, holdAccess, undefined, undefined, { queueDeadline });
  const blockedResult = expect(blocked).rejects.toThrow('Budget append unavailable');
  try {
    await entered.promise;
    const queued = actor.admitDispatch(second, advanceAccess, undefined, undefined,
      { queueDeadline });
    const result = expireAccess
      ? expect(queued).rejects.toThrow('Budget append unavailable')
      : expect(queued).resolves.toBeUndefined();
    elapsed += 2100;
    release.resolve();
    await blockedResult;
    await result;
    expect(actor.state.dispatches).toHaveLength(expireAccess ? 0 : 1);
  } finally {
    release.resolve();
    clock.mockRestore();
  }
}
it.each([false, true])('starts the two-second dispatch check after the queue, expires: %s',
  startsAccessAfterQueue);

async function holdsQueueUntilExpiredWorkFinishes() {
  const nats = await natsFixture();
  onTestFinished(nats.close.bind(nats));
  const actor = new BudgetActor(nats.store, 'test');
  await actor.start(100, 100, 'group');
  const firstCall = { ...call, requestId: 'held', turnId: 'held' };
  const secondCall = { ...call, requestId: 'waiting', turnId: 'waiting' };
  const firstHold = await actor.beginCall(firstCall);
  const secondHold = await actor.beginCall(secondCall);
  const entered = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  const realNow = performance.now.bind(performance);
  let elapsed = 0;
  function now() {
    return realNow() + elapsed;
  }
  async function holdAccess() {
    entered.resolve();
    await release.promise;
  }
  async function checked() {}
  const nextAccess = vi.fn(checked);
  const clock = vi.spyOn(performance, 'now');
  clock.mockImplementation(now);
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  const queueDeadline = performance.now() + 30_000;
  const first = { ...admission(firstHold), callId: 'held', modelCall: firstCall };
  const second = { ...admission(secondHold), callId: 'waiting', modelCall: secondCall };
  const held = actor.admitDispatch(first, holdAccess, undefined, undefined, { queueDeadline });
  const refused = expect(held).rejects.toThrow('Budget append unavailable');
  let waiting: Promise<void> | undefined;
  try {
    await entered.promise;
    waiting = actor.admitDispatch(second, nextAccess, undefined, undefined, { queueDeadline });
    elapsed += 2100;
    await vi.advanceTimersByTimeAsync(2100);
    await refused;
    // A timed-out caller cannot let another command overtake its still-running work.
    expect(nextAccess).not.toHaveBeenCalled();
    release.resolve();
    vi.useRealTimers();
    await waiting;
    expect(actor.state.dispatches).toHaveLength(1);
    expect(actor.state.dispatches[0]?.callId).toBe('waiting');
  } finally {
    release.resolve();
    vi.useRealTimers();
    await waiting;
    clock.mockRestore();
  }
}
it('keeps serial budget ownership until expired access work finishes',
  holdsQueueUntilExpiredWorkFinishes);
