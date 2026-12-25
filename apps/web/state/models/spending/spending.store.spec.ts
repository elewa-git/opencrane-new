import { isSignal } from '@angular/core';
import type { BudgetSummary } from '@opencrane/protocol-models-budgets/types';
import type { EffectDetail } from '@opencrane/protocol-models-effects/types';
import type { ResolutionCommand } from './spending.types';
import { afterEach, expect, it, vi } from 'vitest';
import { deferredReply } from '../../../test/support/deferred-reply';
import type { BudgetCommand } from './limits/budget-limit.types';
import { SpendingStore } from './spending.store';

const budget: BudgetSummary = {
  sequence: 5, defaultPayingGroupId: 'group-a', periodStart: null,
  todayCents: 0, monthCents: 0, reservedCents: 0, ceilingCents: 1000,
  dailyCeilingCents: 500, ceilings: [],
};

const change: BudgetCommand = {
  commandId: 'adjust-limit', expectedSequence: 5, scope: 'global', ceilingCents: 0,
};

const detail: EffectDetail = {
  permitId: 'permit-1', reservationId: 'permit-1', reservedAt: '2026-10-05T08:00:00.000Z',
  reservedCents: 0, settledCents: null, model: 'model-a', priceTableId: 'prices-1',
  sequence: 3, state: 'outcome_unknown', label: 'Outcome unknown', conflict: false,
  reasons: ['settle_timeout'], observations: [], resolution: null, csrf: 'c'.repeat(64),
};

/** Begin a separate visit with no server data or active requests. */
function visit()
{
  const request = vi.fn<typeof fetch>();
  vi.stubGlobal('fetch', request);
  const store = new SpendingStore(document.body);
  return { store, request };
}

/** Keep intercepted requests inside the test that installed them. */
function restore()
{
  vi.unstubAllGlobals();
}
afterEach(restore);

/** Keep the saved limits and charge evidence read-only and private to one visit. */
async function protectSignals()
{
  const { store, request } = visit();
  request.mockResolvedValueOnce(Response.json({ budget }));
  await store.limits.loadBudget();
  const other = visit();
  expect(store.limits.budget()).toEqual(budget);
  expect(other.store.limits.budget()).toBeUndefined();
  for (const field of [
    store.limits.budget, store.limits.budgetLoadedAt, store.limits.budgetState,
    store.limits.budgetSaveState, store.limits.changeReference, store.limits.period,
    store.effects, store.effectsState, store.effectsLoadedAt, store.pageStatus,
    store.drawerEffect, store.drawerReadState, store.drawerSubmitState,
    store.drawerMessage, store.drawerListEffect, store.activePermitId,
    store.returnFocusTo, store.accessLost,
  ])
  {
    expect(isSignal(field)).toBe(true);
    expect(field).not.toHaveProperty('set');
    expect(field).not.toHaveProperty('update');
  }
}

/** An uncertain command is checked with one read. It is never posted again. */
async function followBudgetChange()
{
  const { store, request } = visit();
  const updated = { ...budget, sequence: 6, ceilingCents: 0 };
  request.mockResolvedValueOnce(Response.json({ budget }));
  request.mockResolvedValueOnce(new Response(null, { status: 503 }));
  request.mockResolvedValueOnce(Response.json({ budget: updated }));
  await store.limits.loadBudget();
  await store.limits.saveBudget(change);
  expect(store.limits.budgetSaveState()).toBe('unknown');
  expect(store.limits.changeReference()).toBe('adjust-limit');
  await store.limits.saveBudget(change);
  expect(request).toHaveBeenCalledTimes(2);
  await store.limits.loadBudget();
  expect(request).toHaveBeenCalledTimes(3);
  expect(request.mock.calls[1]?.[1]?.method).toBe('POST');
  expect(request.mock.calls[2]?.[1]?.method).toBeUndefined();
  expect(store.limits.budget()).toEqual(updated);
  expect(store.limits.budgetSaveState()).toBe('idle');
  expect(store.limits.changeReference()).toBe('');
}

/** A refused save ends this visit even when a call lookup later returns valid data. */
async function refuseWhileReading()
{
  const { store, request } = visit();
  const held = deferredReply();
  request.mockResolvedValueOnce(Response.json({ budget }));
  request.mockReturnValueOnce(held.promise);
  request.mockResolvedValueOnce(new Response(null, { status: 403 }));
  await store.limits.loadBudget();
  const loading = store.loadEffects();
  const signal = request.mock.calls[1]?.[1]?.signal;
  expect(signal?.aborted).toBe(false);
  await store.limits.saveBudget(change);
  expect(signal?.aborted).toBe(true);
  held.release(Response.json({ effects: [] }));
  await loading;
  expect(store.accessLost()).toBe(true);
  expect(store.limits.budget()).toBeUndefined();
  expect(store.limits.changeReference()).toBe('');
  expect(store.effectsLoadedAt()).toBeUndefined();
  expect(store.pageStatus()).toBe('Spending needs the Owner or Admin role.');
}

/** A new refusal takes priority over an outstanding save confirmation. */
async function refuseBeforeSaved()
{
  const { store, request } = visit();
  const held = deferredReply();
  request.mockResolvedValueOnce(Response.json({ budget }));
  request.mockReturnValueOnce(held.promise);
  request.mockResolvedValueOnce(new Response(null, { status: 401 }));
  await store.limits.loadBudget();
  const saving = store.limits.saveBudget(change);
  await store.loadEffects();
  expect(store.accessLost()).toBe(true);
  held.release(Response.json({ budget: { ...budget, sequence: 6, ceilingCents: 0 } }));
  await saving;
  expect(store.limits.budget()).toBeUndefined();
  expect(store.limits.budgetSaveState()).toBe('idle');
  expect(store.limits.budgetLoadedAt()).toBeUndefined();
  expect(store.limits.changeReference()).toBe('');
}

/** Losing the resolution reply must not repeat the POST or discard its command ID. */
async function followResolution()
{
  const { store, request } = visit();
  const held = deferredReply();
  request.mockResolvedValueOnce(Response.json(detail));
  request.mockResolvedValueOnce(Response.json({ effects: [] }));
  request.mockReturnValueOnce(held.promise);
  request.mockResolvedValueOnce(new Response(null, { status: 503 }));
  store.openEffect({ permitId: detail.permitId, opener: document.body });
  function ready()
  {
    expect(store.drawerEffect()?.permitId).toBe(detail.permitId);
    expect(request).toHaveBeenCalledTimes(2);
  }
  await vi.waitFor(ready);
  const command: ResolutionCommand = {
    commandId: 'resolution-1', expectedSequence: 3, outcome: 'released', settledCents: 0,
    evidence: [{
      kind: 'dispatch_record', reference: 'record', digest: 'a'.repeat(64), notDispatched: true,
    }],
  };
  const pending = store.sendResolution(command);
  store.closeDrawer();
  const [reminder] = store.pendingNotices();
  if (!reminder)
    throw new Error('Expected a reminder for the closed drawer');
  const fields = Object.keys(reminder);
  expect(fields.sort()).toEqual(['noticeMessage', 'permitId']);
  expect(reminder.permitId).toBe('permit-1');
  expect(reminder.noticeMessage).toContain('resolution-1');
  held.release(new Response(null, { status: 503 }));
  await pending;
  expect(request).toHaveBeenCalledTimes(4);
  expect(request.mock.calls[2]?.[1]?.method).toBe('POST');
  expect(request.mock.calls[3]?.[0]).toBe('/api/org/effects/permit-1');
  expect(request.mock.calls[3]?.[1]?.method).toBeUndefined();
  expect(store.pendingNotices()[0]?.noticeMessage).toContain('resolution-1');
  const resolution = { outcome: 'released', settledCents: 0, evidence: command.evidence };
  request.mockResolvedValueOnce(Response.json({ ...detail, resolution }));
  request.mockResolvedValueOnce(Response.json({ effects: [] }));
  await store.checkPageStatus(detail.permitId);
  expect(request).toHaveBeenCalledTimes(6);
  expect(request.mock.calls[4]?.[0]).toBe('/api/org/effects/permit-1');
  expect(request.mock.calls[4]?.[1]?.method).toBeUndefined();
  expect(store.pageStatus()).toContain('A resolution matching yours is recorded.');
  expect(store.pendingNotices()).toEqual([]);
}

it('gives each spending visit a separate set of read-only signals', protectSignals);
it('uses a read to check a lost budget save response', followBudgetChange);
it('discards a late list after a denied save', refuseWhileReading);
it('ignores a saved budget after the list refused access', refuseBeforeSaved);
it('keeps the original reference after closing a pending resolution', followResolution);
