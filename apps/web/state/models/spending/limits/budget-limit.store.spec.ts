import { isSignal, signal } from '@angular/core';
import { BudgetCapStatus, BudgetChoicesStatus } from '@opencrane/protocol-models-budgets/choices';
import type { BudgetSummary } from '@opencrane/protocol-models-budgets/types';
import { assert, afterEach, expect, it, vi } from 'vitest';
import { deferredReply } from '../../../../test/support/deferred-reply';
import { SpendingReadState } from '../spending.types';
import { BudgetEditorSaveState } from './budget-limit.types';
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
  const load = signal<SpendingReadState>(SpendingReadState.Ready);
  const save = signal<BudgetEditorSaveState>(BudgetEditorSaveState.Idle);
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
  const organisationWide = 'global';
  const draft = expect(store.command());
  draft.toMatchObject({
    scope: organisationWide, expectedSequence: 6, ceilingCents: 29, dailyCeilingCents: 8,
    defaultPayingGroupId: 'group-b',
  });
  assert.strictEqual(other.store.expanded(), false);
  assert.strictEqual(other.store.monthly(), '10.00');
  assert.isUndefined(other.store.command());
  for (const field of [store.monthly, store.daily, store.scope, store.expanded, store.invalid,
    store.defaultGroup, store.choices, store.next, store.choiceState, store.settingsOpen, store.scopeId])
  {
    assert.strictEqual(isSignal(field), true);
    assert.notProperty(field, 'set');
    assert.notProperty(field, 'update');
  }
}

/** A failed amount check keeps the other field intact for correction. */
function invalidAmount()
{
  const { store } = visit();
  store.toggle();
  store.changeMonthly('0.001');
  store.changeDaily('-1');
  assert.isUndefined(store.command());
  assert.strictEqual(store.invalid(), 'monthly-ceiling');
  store.changeMonthly('0');
  assert.strictEqual(store.invalid(), '');
  assert.isUndefined(store.command());
  assert.strictEqual(store.invalid(), 'daily-ceiling');
  store.changeDaily('0');
  const corrected = expect(store.command());
  corrected.toMatchObject({ ceilingCents: 0, dailyCeilingCents: 0 });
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
  assert.strictEqual(signal?.aborted, false);
  store.close();
  assert.strictEqual(signal?.aborted, true);
  held.release(new Response(null, { status: 403 }));
  await pending;
  assert.lengthOf(refused.mock.calls, 0);
  assert.deepEqual(store.choices(), []);
}

/** Remove a previous page before reporting that the person no longer has access. */
async function loseAccess()
{
  const { store, refused } = visit();
  const request = vi.fn<typeof fetch>();
  const cap = { status: BudgetCapStatus.Unavailable };
  const row = { id: 'group-a', displayName: 'Private', sequence: 3, cap };
  const page = { rows: [row], next: 'group-b', status: BudgetChoicesStatus.Current };
  request.mockResolvedValueOnce(Response.json(page));
  request.mockResolvedValueOnce(new Response(null, { status: 401 }));
  vi.stubGlobal('fetch', request);
  await store.loadChoices();
  assert.deepEqual(store.choices(), [row]);
  await store.loadChoices(store.next());
  const expectedUrl = '/api/org/models/scope-choices?kind=paying_group&limit=50&after=group-b';
  assert.strictEqual(request.mock.calls[1]?.[0], expectedUrl);
  assert.deepEqual(store.choices(), []);
  assert.isNull(store.next());
  assert.strictEqual(store.choiceState(), 'idle');
  const refusal = expect(refused);
  refusal.toHaveBeenCalledExactlyOnceWith();
}

it('keeps one draft per visit through a usage update', protectDraft);
it('supports correcting both amounts and saving a zero budget', invalidAmount);
it('aborts a choice lookup when the editor closes', closeDuringRead);
it('clears all choices and reports a refused lookup', loseAccess);
