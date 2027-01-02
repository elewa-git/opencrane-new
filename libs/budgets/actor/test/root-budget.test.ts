import { replayBudgets } from '@opencrane/budgets-accounting';
import { setTimeout as delay } from 'node:timers/promises';
import { jetstreamManager } from '@nats-io/jetstream';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { parseEventByType } from '@opencrane/events/parse';
import { natsFixture } from '@opencrane/nats-broker-fixture';
import { databases } from '@opencrane/authz-fixture';
import { pgDb } from '@opencrane/projections-database/postgres';
import { ProjectionRunner } from '@opencrane/projections/runner';
import { createLogger } from '@opencrane/observability';
import { BudgetActor } from '../src/actor.ts';
import { budgets } from '@opencrane/budgets-accounting';
import { readBudget } from '@opencrane/budgets-pages';
import { applyBudget } from '@opencrane/budgets-replay';
import { emptyBudget } from '@opencrane/budgets-replay/snapshot';
import { budgetSummary, totals } from '@opencrane/budgets-replay/totals';
import type { BudgetState } from '@opencrane/budgets-replay/types';
import { priceTableId } from '@opencrane/models-pricing';
import { envelope } from '@opencrane/event-store/model-event';
import { history } from '@opencrane/event-store/event-history';
import { checkRootReservation } from '@opencrane/budgets-root';
import { rootTotals } from '@opencrane/budgets-root/allowance';

let nats: Awaited<ReturnType<typeof natsFixture>>;
let actor: BudgetActor;
let clock: Date;
const binding = { requesterId: 'alice', conversationId: 'conversation', turnId: 'turn',
  threadId: 'thread', assistantId: 'assistant', computerId: 'computer', generation: 1,
  payingGroupId: 'group', allowanceCents: 1000 };
const call = { requesterId: 'alice', conversationId: 'conversation', turnId: 'turn',
  threadId: 'thread', assistantId: 'assistant', computerId: 'computer', generation: 1,
  payingGroupId: 'group', model: 'gpt-6-luna', priceTableId,
  contextDigest: '0'.repeat(64) };
function now() { return clock; }
async function setup() {
  nats = await natsFixture();
  clock = new Date('2026-10-10T12:00:00Z');
  actor = new BudgetActor(nats.store, 'test', now);
  await actor.start(10_000, 10_000, 'group');
}
async function close() { await nats.close(); }
beforeEach(setup);
afterEach(close);
async function startCall(rootId: string) {
  return actor.beginCall(call, undefined, undefined, rootId);
}
async function settle(reservationId: string, settledCents: number) {
  const data = { reservationId, permitId: reservationId, settledCents,
    outcome: 'settled', resolvedBy: 'owner',
    evidence: [{ kind: 'provider_receipt', reference: 'receipt',
      digest: '0'.repeat(64), amountCents: settledCents }] };
  const event = { ...envelope('test', `effect-${reservationId}`, 'effect.resolved', data),
    principal: { kind: 'human' as const, id: 'owner' } };
  await actor.settle(event);
}
async function usedRoot() {
  const root = await actor.setRootAllowance(binding);
  const first = await startCall(root.rootId);
  await settle(first, 240);
  await startCall(root.rootId);
  return root;
}
async function refusesOnlyRoot() {
  const root = await usedRoot();
  expect(rootTotals(actor.state, root.rootId)).toEqual({
    settledCents: 240, heldCents: 0, availableCents: 760 });
  const crossing = await startCall(root.rootId);
  await settle(crossing, 761);
  const before = await nats.store.head();
  await expect(startCall(root.rootId)).rejects.toMatchObject({
    reason: 'allowance_exhausted', availableCents: 0 });
  expect(root.stop).toBeUndefined();
  expect(await nats.store.head()).toBe(before);
  const other = { ...binding, turnId: 'other', threadId: 'other' };
  const second = await actor.setRootAllowance(other);
  await actor.beginCall({ ...call, turnId: 'other', threadId: 'other' },
    undefined, undefined, second.rootId);
  expect(budgetSummary(actor.state, clock)).not.toHaveProperty('roots');
}
it('blocks the next paid call only on the root that crossed its allowance', refusesOnlyRoot);
async function fitsExactly() {
  const root = await usedRoot();
  await settle(await startCall(root.rootId), 760);
  expect(rootTotals(actor.state, root.rootId).availableCents).toBe(0);
  await expect(startCall(root.rootId)).rejects.toMatchObject({ reason: 'allowance_exhausted' });
  for (const scope of [undefined, { scope: 'paying_group' as const, scopeId: 'group' },
    { scope: 'assistant' as const, scopeId: 'assistant' }]) {
    expect(totals(actor.state, clock, scope)).toMatchObject({ monthCents: 1000, reservedCents: 0 });
  }
}
it('blocks at exactly the allowance and counts each call once at every scope', fitsExactly);
async function preservesFractionalSpend() {
  const root = await actor.setRootAllowance({ ...binding, allowanceCents: 1 });
  async function runSmallCall() {
    const id = await startCall(root.rootId);
    await actor.effect(id, { inputTokens: 50_000, outputTokens: 0 });
    const effects = await history(nats.store, `effect-${id}`, 'test');
    await actor.settle(effects[0]!.event);
  }
  // Each call costs 0.475 cents. Two still fit despite rounding to one cent for display.
  await runSmallCall();
  await runSmallCall();
  expect(rootTotals(actor.state, root.rootId)).toMatchObject({ settledCents: 1, heldCents: 0 });
  actor = new BudgetActor(nats.store, 'test', now);
  await actor.start();
  await runSmallCall();
  expect(rootTotals(actor.state, root.rootId)).toMatchObject({ settledCents: 2, availableCents: 0 });
  await expect(startCall(root.rootId)).rejects.toMatchObject({ reason: 'allowance_exhausted' });
}
it('adds fractional charges before checking the root allowance across restart',
  preservesFractionalSpend);
async function checksAdmission() {
  const earlier = { ...call, turnId: 'earlier' };
  const reservation = await actor.beginCall(earlier);
  await settle(reservation, 10);
  await actor.beginCall(earlier);
  await actor.configure({ scope: 'global', dailyCeilingCents: 540, ceilingCents: 940,
    setBy: 'owner' });
  await actor.configure({ scope: 'paying_group', scopeId: 'group', ceilingCents: 290,
    setBy: 'owner' });
  await actor.configure({ scope: 'assistant', scopeId: 'assistant', ceilingCents: 220,
    setBy: 'owner' });
  const root = await actor.setRootAllowance(binding);
  expect(root.allowanceCents).toBe(1000);
  await startCall(root.rootId);
  expect(totals(actor.state, clock)).toMatchObject({ monthCents: 10, reservedCents: 0 });
  await actor.configure({ scope: 'assistant', scopeId: 'assistant', ceilingCents: 0,
    setBy: 'owner' });
  await expect(actor.setRootAllowance({ ...binding, turnId: 'new', allowanceCents: 1 }))
    .rejects.toMatchObject({ reason: 'ceiling_stop' });
}
it('admits a full allowance while each scope has budget and respects a zero ceiling', checksAdmission);
async function concurrentCalls() {
  const root = await usedRoot();
  const [first, second] = await Promise.all([startCall(root.rootId), startCall(root.rootId)]);
  expect(rootTotals(actor.state, root.rootId)).toMatchObject({ heldCents: 0, availableCents: 760 });
  await settle(first, 400);
  await settle(second, 361);
  expect(rootTotals(actor.state, root.rootId).settledCents).toBe(1001);
  await expect(startCall(root.rootId)).rejects.toMatchObject({ reason: 'allowance_exhausted' });
}
it('admits concurrent calls until their actual costs exhaust the allowance', concurrentCalls);
async function matchesBinding() {
  const root = await actor.setRootAllowance(binding);
  await actor.configure({ scope: 'global', ceilingCents: 30_000, setBy: 'owner' });
  const before = await nats.store.head();
  expect(await actor.setRootAllowance(binding)).toEqual(root);
  for (const field of ['requesterId', 'threadId', 'assistantId', 'computerId', 'generation',
    'payingGroupId', 'allowanceCents'] as const) {
    const value = typeof binding[field] === 'number' ? 2 : 'changed';
    await expect(actor.setRootAllowance({ ...binding, [field]: value }))
      .rejects.toThrow('Root binding conflict');
    if (field !== 'allowanceCents') {
      await expect(actor.beginCall({ ...call, [field]: value }, undefined, undefined, root.rootId))
        .rejects.toThrow('Root binding conflict');
    }
  }
  await expect(actor.beginCall(call)).rejects.toThrow('Root binding conflict');
  await expect(startCall('unknown')).rejects.toThrow('Root binding conflict');
  expect(await nats.store.head()).toBe(before);
}
it('requires the saved binding and root id and returns unchanged retries without appending',
  matchesBinding);
async function stopsOnCeiling() {
  const root = await actor.setRootAllowance(binding);
  const other = await actor.beginCall({ ...call, turnId: 'unrooted' });
  await settle(other, 10_001);
  await expect(startCall(root.rootId)).rejects.toMatchObject({ reason: 'ceiling_stop' });
  const rows = await history(nats.store, 'budget-test', 'test');
  const stopId = rows.at(-2)?.event.id;
  expect(rows.at(-2)?.event.type).toBe('budget.exhausted');
  expect(rows.at(-1)?.event).toMatchObject({ type: 'budget.root_stopped',
    data: { reason: 'ceiling_stop', stopId } });
}
it('saves existing ceiling exhaustion and links the root stop to it', stopsOnCeiling);
async function keepsAdmissionPosition() {
  const root = await actor.setRootAllowance(binding);
  await actor.configure({ scope: 'global', dailyCeilingCents: 0, ceilingCents: 0, setBy: 'owner' });
  await actor.configure({ scope: 'global', dailyCeilingCents: 20_000, ceilingCents: 20_000,
    setBy: 'owner' });
  await expect(actor.beginCall(call, undefined, Number.MAX_SAFE_INTEGER, root.rootId))
    .rejects.toMatchObject({ reason: 'ceiling_stop' });
}
it('uses the root admission position even after caps recover before its first call',
  keepsAdmissionPosition);
async function replaysLifetime() {
  const root = await actor.setRootAllowance({ ...binding, allowanceCents: 300 });
  const reservation = await startCall(root.rootId);
  await settle(reservation, 240);
  await settle(reservation, 330);
  expect(rootTotals(actor.state, root.rootId)).toEqual({
    settledCents: 330, heldCents: 0, availableCents: 0 });
  await expect(startCall(root.rootId)).rejects.toThrow();
  await actor.configure({ scope: 'global', ceilingCents: 30_000, dailyCeilingCents: 30_000,
    setBy: 'owner' });
  clock = new Date('2026-11-01T12:00:00Z');
  await actor.period();
  actor = new BudgetActor(nats.store, 'test', now);
  await actor.start();
  const before = await nats.store.head();
  await expect(startCall(root.rootId)).rejects.toThrow();
  expect(await nats.store.head()).toBe(before);
  await settle(reservation, 400);
  const storage = await databases();
  try {
    const db = pgDb(storage.queue);
    const logger = createLogger('test', { level: 'silent' });
    const runner = new ProjectionRunner(db, nats.store, logger);
    const position = await nats.store.head();
    await runner.initialise(budgets);
    await runner.run(budgets);
    await runner.initialise(replayBudgets);
    await runner.run(replayBudgets);
    expect(await readBudget(db, 'test')).toEqual(actor.state);
    const replay = await db.query<{ state: unknown }>('SELECT state FROM model_budgets_replay');
    expect(replay.rows[0]?.state).toEqual(JSON.parse(JSON.stringify(actor.state)));
    expect(rootTotals(actor.state, root.rootId)).toEqual({
      settledCents: 400, heldCents: 0, availableCents: 0 });
    expect(await nats.store.head()).toBe(position);
  } finally { await storage.close(); }
}
it('keeps conflicting evidence, late settlement and lifetime totals through restart and PG replay',
  replaysLifetime);
async function recoversLostReply() {
  const manager = await jetstreamManager(nats.connection);
  await manager.streams.update('EVENTS', { duplicate_window: 1_000_000_000 });
  const append = nats.store.append.bind(nats.store);
  async function loseReply(input: Parameters<typeof append>[0]) {
    await append(input);
    nats.store.append = append;
    return { status: 'unavailable' as const, cause: new Error('Reply lost') };
  }
  nats.store.append = loseReply;
  await expect(actor.setRootAllowance(binding)).rejects.toThrow();
  await delay(1100);
  actor = new BudgetActor(nats.store, 'test', now);
  await actor.start();
  const before = await nats.store.head();
  const root = await actor.setRootAllowance(binding);
  expect(await actor.setRootAllowance(binding)).toEqual(root);
  expect(await nats.store.head()).toBe(before);
}
it('recovers a lost reply beyond NATS deduplication without another allocation', recoversLostReply);
async function rejectsOldLeader(operation: string) {
  const root = await actor.setRootAllowance(binding);
  const old = actor;
  actor = new BudgetActor(nats.store, 'test', now);
  await actor.start();
  const before = await nats.store.head();
  if (operation === 'call') {
    await expect(old.beginCall(call, undefined, undefined, root.rootId)).rejects.toThrow('fence');
  } else {
    await expect(old.setRootAllowance({ ...binding, turnId: 'new' })).rejects.toThrow('fence');
  }
  expect(await nats.store.head()).toBe(before);
}
it.each(['call', 'set'])('prevents a replaced leader from saving a root %s', rejectsOldLeader);

async function rejectsInvalidAllowance(allowanceCents: number) {
  const before = await nats.store.head();
  await expect(actor.setRootAllowance({ ...binding, allowanceCents }))
    .rejects.toThrow('Invalid root allowance');
  expect(await nats.store.head()).toBe(before);
}
it.each([0, 1001, 1.5, Number.MAX_SAFE_INTEGER + 1])(
  'refuses an invalid allowance of %s without writing', rejectsInvalidAllowance);

async function refusesLateAllocation() {
  await actor.beginCall(call);
  await expect(actor.setRootAllowance(binding)).rejects.toThrow('Root binding conflict');
}
it('refuses an allowance after that turn already began a call without a root', refusesLateAllocation);

async function replayStoppedRoot(rootId: string, reason: string) {
  const storage = await databases();
  try {
    const db = pgDb(storage.queue);
    const logger = createLogger('test', { level: 'silent' });
    const runner = new ProjectionRunner(db, nats.store, logger);
    const before = await nats.store.head();
    await runner.initialise(budgets);
    await runner.run(budgets);
    await runner.initialise(replayBudgets);
    await runner.run(replayBudgets);
    expect(await readBudget(db, 'test')).toEqual(actor.state);
    const rows = await db.query<{ state: BudgetState }>('SELECT state FROM model_budgets_replay');
    const replayed = rows.rows[0]!.state;
    expect(replayed).toEqual(actor.state);
    await expect(checkRootReservation(replayed, call, rootId))
      .rejects.toMatchObject({ reason });
    expect(await nats.store.head()).toBe(before);
  } finally {
    await storage.close();
  }
}
async function permitsDispatch() {}
async function settlesAfterOverrun() {
  const root = await actor.setRootAllowance({ ...binding, allowanceCents: 200 });
  const reservation = await startCall(root.rootId);
  const lateReservation = await startCall(root.rootId);
  const dispatch = { callId: 'late-call', decisionId: 'late-decision',
    bodyDigest: '1'.repeat(64), reservationId: lateReservation, modelCall: call };
  await actor.admitDispatch(dispatch, permitsDispatch);
  await settle(reservation, 240);
  expect(rootTotals(actor.state, root.rootId)).toEqual({
    settledCents: 240, heldCents: 0, availableCents: 0 });
  const reason = 'allowance_exhausted';
  await expect(startCall(root.rootId)).rejects.toMatchObject({ reason, availableCents: 0 });
  expect(root.stop).toBeUndefined();
  const beforeRetry = await nats.store.head();
  await settle(reservation, 240);
  await expect(startCall(root.rootId)).rejects.toMatchObject({ reason });
  expect(await nats.store.head()).toBe(beforeRetry);
  const alerts = await history(nats.store, `security-${reservation}`, 'test');
  expect(alerts).toHaveLength(0);
  const otherBinding = { ...binding, turnId: 'other', threadId: 'other' };
  const otherCall = { ...call, turnId: 'other', threadId: 'other' };
  const other = await actor.setRootAllowance(otherBinding);
  await actor.beginCall(otherCall, undefined, undefined, other.rootId);
  actor = new BudgetActor(nats.store, 'test', now);
  await actor.start();
  await expect(startCall(root.rootId)).rejects.toMatchObject({ reason });
  await expect(actor.releaseUndispatched(lateReservation)).rejects.toThrow('may have been dispatched');
  await settle(lateReservation, 70);
  const afterLate = await nats.store.head();
  await settle(lateReservation, 70);
  expect(await nats.store.head()).toBe(afterLate);
  expect(rootTotals(actor.state, root.rootId)).toEqual({
    settledCents: 310, heldCents: 0, availableCents: 0 });
  expect(totals(actor.state, clock)).toMatchObject({ monthCents: 310, reservedCents: 0 });
  await expect(startCall(root.rootId)).rejects.toMatchObject({ reason });
  const rows = await history(nats.store, 'budget-test', 'test');
  function isRootStop(row: (typeof rows)[number]) {
    return row.event.type === 'budget.root_stopped';
  }
  expect(rows.filter(isRootStop)).toHaveLength(0);
  await replayStoppedRoot(root.rootId, reason);
}
it('records both charges across restart without cancelling a dispatched call or raising alerts',
  settlesAfterOverrun);

async function keepsFirstStop(firstReason: 'allowance_exhausted' | 'ceiling_stop') {
  const root = await actor.setRootAllowance(binding);
  const allowanceStop = { rootId: root.rootId, reason: 'allowance_exhausted',
    attemptedBoundCents: 1001, availableCents: 1000 };
  const ceilingStop = { rootId: root.rootId, reason: 'ceiling_stop', stopId: 'ceiling-event' };
  let stops = [allowanceStop, ceilingStop];
  if (firstReason === 'ceiling_stop') stops = [ceilingStop, allowanceStop];
  const live = emptyBudget();
  const historyBefore = await history(nats.store, 'budget-test', 'test');
  for (const row of historyBefore) applyBudget(live, row.event, row.sequence);
  let sequence = historyBefore.at(-1)!.sequence;
  for (const stop of stops) {
    const event = envelope('test', 'budget-test', 'budget.root_stopped', stop);
    const result = await nats.store.append({ event, expectedSequence: sequence });
    expect(result.status).toBe('appended');
    if (result.status !== 'appended') throw new Error('Stop fixture append failed');
    sequence = result.sequence;
    applyBudget(live, event, sequence);
    expect(live.roots[0]?.stop).toEqual(stops[0]);
    await expect(checkRootReservation(live, call, root.rootId))
      .rejects.toMatchObject({ reason: firstReason });
  }
  actor = new BudgetActor(nats.store, 'test', now);
  await actor.start();
  expect(actor.state.roots[0]?.stop).toEqual(stops[0]);
  const before = await nats.store.head();
  await expect(startCall(root.rootId)).rejects.toMatchObject({ reason: firstReason });
  expect(await nats.store.head()).toBe(before);
  await replayStoppedRoot(root.rootId, firstReason);
}
it.each(['allowance_exhausted', 'ceiling_stop'] as const)(
  'keeps %s as the first of two different stops live and through replay', keepsFirstStop);

async function retriesSettlement() {
  const root = await actor.setRootAllowance({ ...binding, allowanceCents: 200 });
  const reservation = await startCall(root.rootId);
  const append = nats.store.append.bind(nats.store);
  async function failWrite(command: Parameters<typeof append>[0]) {
    const parsed = parseEventByType(command.event);
    if (parsed.success && parsed.event.type === 'budget.settled') {
      nats.store.append = append;
      return { status: 'unavailable' as const, cause: new Error('Write unavailable') };
    }
    return append(command);
  }
  nats.store.append = failWrite;
  await expect(settle(reservation, 240)).rejects.toThrow();
  actor = new BudgetActor(nats.store, 'test', now);
  await actor.start();
  expect(rootTotals(actor.state, root.rootId)).toEqual({
    settledCents: 0, heldCents: 0, availableCents: 200 });
  await startCall(root.rootId);
  await settle(reservation, 240);
  const beforeRetry = await nats.store.head();
  await settle(reservation, 240);
  expect(await nats.store.head()).toBe(beforeRetry);
  expect(rootTotals(actor.state, root.rootId)).toEqual({
    settledCents: 240, heldCents: 0, availableCents: 0 });
  await expect(startCall(root.rootId)).rejects.toMatchObject({ reason: 'allowance_exhausted' });
}
it('counts an actual charge once even when its first settlement write fails', retriesSettlement);

async function keepsStopBeforeLateOverrun() {
  const root = await actor.setRootAllowance(binding);
  const reservation = await startCall(root.rootId);
  await actor.configure({ scope: 'global', dailyCeilingCents: 0, ceilingCents: 0, setBy: 'owner' });
  await expect(startCall(root.rootId)).rejects.toMatchObject({ reason: 'ceiling_stop' });
  const originalStop = root.stop;
  const before = await nats.store.head();
  await settle(reservation, 1240);
  expect(root.stop).toEqual(originalStop);
  expect(await nats.store.head()).toBe(before + 1);
  expect(rootTotals(actor.state, root.rootId)).toEqual({
    settledCents: 1240, heldCents: 0, availableCents: 0 });
  await expect(startCall(root.rootId)).rejects.toMatchObject({ reason: 'ceiling_stop' });
  await replayStoppedRoot(root.rootId, 'ceiling_stop');
}
it('keeps an earlier ceiling stop when a late charge crosses the allowance',
  keepsStopBeforeLateOverrun);
