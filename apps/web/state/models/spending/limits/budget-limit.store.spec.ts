import { isSignal, signal } from '@angular/core';
import type { BudgetSummary } from '@opencrane/protocol-models-budgets/types';
import { afterEach, expect, it, vi } from 'vitest';
import { deferredReply } from '../../../../test/support/deferred-reply';
import type { SpendingReadState } from '../spending.types';
import type { BudgetEditorSaveState } from './budget-limit.types';
import { BudgetLimitStore } from './budget-limit.store';

const budget: BudgetSummary = {
  sequence: 5, defaultPayingGroupId: 'group-a', periodStart: null,
  todayCents: 0, monthCents: 0, reservedCents: 0, ceilingCents: 1000,
  dailyCeilingCents: 500, ceilings: [],
};

/** Give each visit its own budget and refusal handler. */
function visit()
{
  const current = signal(budget);
  const refused = vi.fn();
  const load = signal<SpendingReadState>('ready');
  const save = signal<BudgetEditorSaveState>('idle');
  const store = new BudgetLimitStore(current, load, save, refused);
  store.showBudget(budget, undefined);
  return { store, current, refused };
}

/** Leave later tests using the browser request function. */
function restore()
{
  vi.unstubAllGlobals();
}
afterEach(restore);

/** A newer usage receipt changes the version to save without replacing a draft. */
function protectDraft()
{
  const { store, current } = visit();
  const other = visit();
  store.toggle();
  store.changeMonthly('0,29');
  store.changeDaily('0.08');
  store.changeDefaultGroup('group-b');
  const usage = { ...budget, sequence: 6, monthCents: 3, todayCents: 3 };
  current.set(usage);
  store.showBudget(usage, budget);
  expect(store.command()).toMatchObject({
    scope: 'global', expectedSequence: 6, ceilingCents: 29, dailyCeilingCents: 8,
    defaultPayingGroupId: 'group-b',
  });
  expect(other.store.expanded()).toBe(false);
  expect(other.store.monthly()).toBe('10.00');
  expect(other.store.command()).toBeUndefined();
  for (const field of [store.monthly, store.daily, store.scope, store.expanded, store.invalid,
    store.defaultGroup, store.choices, store.next, store.choiceState, store.settingsOpen, store.scopeId])
  {
    expect(isSignal(field)).toBe(true);
    expect(field).not.toHaveProperty('set');
    expect(field).not.toHaveProperty('update');
  }
}

/** A failed amount check keeps the other field intact for correction. */
function invalidAmount()
{
  const { store } = visit();
  store.toggle();
  store.changeMonthly('0.001');
  store.changeDaily('-1');
  expect(store.command()).toBeUndefined();
  expect(store.invalid()).toBe('monthly-ceiling');
  store.changeMonthly('0');
  expect(store.invalid()).toBe('');
  expect(store.command()).toBeUndefined();
  expect(store.invalid()).toBe('daily-ceiling');
  store.changeDaily('0');
  expect(store.command()).toMatchObject({ ceilingCents: 0, dailyCeilingCents: 0 });
}

/** A cancelled lookup cannot restore private choices or refuse a new visit. */
async function closeDuringRead()
{
  const { store, refused } = visit();
  const request = vi.fn<typeof fetch>();
  const held = deferredReply();
  request.mockReturnValueOnce(held.promise);
  vi.stubGlobal('fetch', request);
  const pending = store.loadChoices();
  const signal = request.mock.calls[0]?.[1]?.signal;
  expect(signal?.aborted).toBe(false);
  store.close();
  expect(signal?.aborted).toBe(true);
  held.release(new Response(null, { status: 403 }));
  await pending;
  expect(refused).not.toHaveBeenCalled();
  expect(store.choices()).toEqual([]);
}

/** Remove a previous page before reporting that the person no longer has access. */
async function loseAccess()
{
  const { store, refused } = visit();
  const request = vi.fn<typeof fetch>();
  const row = { id: 'group-a', displayName: 'Private', sequence: 3, cap: { status: 'unavailable' } };
  request.mockResolvedValueOnce(Response.json({ rows: [row], next: 'group-b', status: 'current' }));
  request.mockResolvedValueOnce(new Response(null, { status: 401 }));
  vi.stubGlobal('fetch', request);
  await store.loadChoices();
  expect(store.choices()).toEqual([row]);
  await store.loadChoices(store.next());
  expect(request.mock.calls[1]?.[0]).toBe(
    '/api/org/models/scope-choices?kind=paying_group&limit=50&after=group-b',
  );
  expect(store.choices()).toEqual([]);
  expect(store.next()).toBeNull();
  expect(store.choiceState()).toBe('idle');
  expect(refused).toHaveBeenCalledExactlyOnceWith();
}

it('keeps one draft per visit through a usage update', protectDraft);
it('supports correcting both amounts and saving a zero budget', invalidAmount);
it('aborts a choice lookup when the editor closes', closeDuringRead);
it('clears all choices and reports a refused lookup', loseAccess);
