/** @file Provide model call examples and verify the amounts shown in organisation spending. */
import assert from 'node:assert/strict';
import type { Page, Response, Route } from 'playwright';
import { expect } from 'vitest';

import type { StoredEvent } from '@opencrane/event-store/contract';
import type { EventStore } from '@opencrane/event-store/jetstream';
import { EffectEventType } from '@opencrane/events-effects';
import type { BudgetActor } from '@opencrane/models/budget-actor';
import type { EffectStatus } from '@opencrane/protocol-models-effects/types';

/** Reserve the same private call for each effect list, detail and settlement check. */
export function beginPrivateCall(actor: BudgetActor)
{
  const call = {
    model: 'gpt-6.1-sol', priceTableId: 'openai-2026-10-02-all-eur95',
    computerId: 'computer', assistantId: 'personal-alice', requesterId: 'alice',
    conversationId: 'private-conversation', turnId: 'private-turn', threadId: 'private-thread',
    payingGroupId: 'installation-default', contextDigest: '0'.repeat(64),
  };
  return actor.beginCall(call);
}

/** Select the report that the actor must settle for each completed call. */
export function observedCall(row: StoredEvent)
{
  return row.event.type === EffectEventType.Observed;
}

/** Keep the expected order, failure reason and charges independent of the HTTP implementation. */
export function checkSpendingEffects(effects: EffectStatus[], permits: string[])
{
  function permit(effect: EffectStatus)
  {
    return effect.permitId;
  }
  const ids = effects.map(permit);
  assert.equal(effects.length, 50);
  assert.deepEqual(ids, permits);
  for (const effect of effects.slice(0, 25)) {
    assert.equal(effect.state, 'outcome_unknown');
    assert.equal(effect.reservedCents, 0);
    assert.equal(effect.settledCents, null);
    assert.deepEqual(effect.reasons, ['settle_timeout']);
  }
  for (const effect of effects.slice(25)) {
    assert.equal(effect.state, 'settled');
    assert.equal(effect.reservedCents, 0);
    assert.equal(effect.settledCents, 1);
    assert.deepEqual(effect.reasons, []);
  }
}

/** Keep a refused draft editable and verify the corrected euro amount reaches the budget service. */
export async function checkSpendingEditor(page: Page, store: Pick<EventStore, 'head'>) {
  const organisationNavigation = page.getByRole('navigation', {
    name: 'Organisation settings', exact: true,
  });
  const spendingLink = organisationNavigation.getByRole('link', { name: 'Spending', exact: true });
  await spendingLink.click();
  await page.getByRole('heading', { name: 'AI & spending', exact: true }).waitFor();
  await page.getByRole('button', { name: 'Edit limits' }).click();
  const monthly = page.getByLabel('Monthly limit (EUR)');
  await monthly.fill('300.00');
  // Simulate a stale directory entry. Both saves still go to the real budget service.
  async function formerGroup(route: Route) {
    const group = { id: 'unknown-payer', displayName: 'Former group', sequence: 1,
      cap: { status: 'not_configured' } };
    await route.fulfill({ json: { status: 'current', rows: [group], next: null } });
  }
  await page.route('**/api/org/models/scope-choices?*', formerGroup, { times: 1 });
  await page.getByText('Payment settings', { exact: true }).click();
  const payer = page.getByLabel('Default paying group for new personal work');
  await payer.selectOption({ label: 'Former group' });
  function isBudgetPost(response: Response) {
    return response.request().method() === 'POST' &&
      response.url().endsWith('/api/org/models');
  }
  const beforeRefusal = await store.head('budget-test');
  const budgetRefused = page.waitForResponse(isBudgetPost);
  await page.getByRole('button', { name: 'Save budget' }).click();
  const refusedResponse = await budgetRefused;
  expect(refusedResponse.status()).toBe(422);
  expect(await refusedResponse.json()).toEqual({
    status: 'refused', reason: 'spending_choice_unavailable',
  });
  await page.getByText('This spending choice is unavailable. Choose another group or active shared assistant.').waitFor();
  expect(await monthly.inputValue()).toBe('300.00');
  expect(await payer.inputValue()).toBe('unknown-payer');
  expect(await page.getByRole('button', { name: 'Save budget' }).isEnabled()).toBe(true);
  expect(await store.head('budget-test')).toBe(beforeRefusal);
  await payer.selectOption({ label: 'Current default' });
  const budgetSaved = page.waitForResponse(isBudgetPost);
  await page.getByRole('button', { name: 'Save budget' }).click();
  const savedBudget = await budgetSaved;
  expect(savedBudget.status()).toBe(200);
  expect(savedBudget.request().postDataJSON()).toMatchObject({
    ceilingCents: 30000, defaultPayingGroupId: 'installation-default',
  });
  await page.getByText('Budget saved').waitFor();
  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: 900 });
    expect(await page.evaluate('document.documentElement.scrollWidth <= innerWidth')).toBe(true);
    await monthly.waitFor();
    if (!await payer.isVisible()) await page.getByText('Payment settings', { exact: true }).click();
    await payer.waitFor();
    // A closed connection dialog has no tap targets until the admin opens it.
    const spending = page.locator('oc-spending');
    const controls = spending.locator('input:visible, select:visible, button:visible, summary:visible');
    for (const control of await controls.all()) {
      const description = await control.evaluate(element => element.outerHTML.slice(0, 120));
      expect((await control.boundingBox())?.height, description).toBeGreaterThanOrEqual(44);
    }
    await page.screenshot({ path: `/tmp/p3-13-budgets-${width}.png`, fullPage: true });
  }
}
