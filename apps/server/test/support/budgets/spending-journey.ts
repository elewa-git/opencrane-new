/** @file Provide model call examples and verify the amounts shown in organisation spending. */

import assert from 'node:assert/strict';
import type { Locator, Page, Response, Route } from 'playwright';
import { expect } from 'vitest';
import { z } from 'zod';

import type { StoredEvent } from '@opencrane/event-store/contract';
import type { EventStore } from '@opencrane/event-store/jetstream';
import { EffectEventType } from '@opencrane/events-effects';
import type { BudgetActor } from '@opencrane/models/budget-actor';
import {
  budgetCommandSchema, spendingChoiceRefusalSchema,
} from '@opencrane/protocol-models-budgets';
import type { EffectStatus } from '@opencrane/protocol-models-effects/types';

import { HttpMethod } from '../../conversations/examples.ts';

/** Send the same stale directory reply even if the service's terms change. */
const missingCap = 'not_configured';
const currentList = 'current';
const formerId = 'unknown-payer';
const formerName = 'Former group';

/** Check the refusal independently of the writer that produced it. */
const refused = 'refused';
const unavailable = 'spending_choice_unavailable';
const refusalText = 'This spending choice is unavailable. Choose another group or active shared assistant.';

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
  /** Compare the returned order with the order in which the actor reserved each call. */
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

/** Return a group that the budget service no longer accepts for the first attempt. */
async function formerGroup(route: Route)
{
  const group = { id: formerId, displayName: formerName, sequence: 1, cap: { status: missingCap } };
  const json = { status: currentList, rows: [group], next: null };
  await route.fulfill({ json });
}

/** Match the budget save independently of the other server requests the page may make. */
function isBudgetPost(response: Response)
{
  const request = response.request();
  const url = response.url();
  return request.method() === HttpMethod.Write && url.endsWith('/api/org/models');
}

/** Identify a control in a failed size assertion without dumping the entire document. */
function describeControl(element: Element)
{
  return element.outerHTML.slice(0, 120);
}

/** Check that a closed connection dialogue adds no visible controls at either screen width. */
async function checkLayout(page: Page, monthly: Locator, payer: Locator)
{
  const payment = page.getByText('Payment settings', { exact: true });
  const minimumHeight = 44;
  const withinViewport = z.boolean();
  const checkWidth = 'document.documentElement.scrollWidth <= innerWidth';
  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: 900 });
    const fits = withinViewport.parse(await page.evaluate(checkWidth));
    assert.equal(fits, true);
    await monthly.waitFor();
    if (!await payer.isVisible())
      await payment.click();
    await payer.waitFor();
    const spending = page.locator('oc-spending');
    const controls = spending.locator('input:visible, select:visible, button:visible, summary:visible');
    for (const control of await controls.all()) {
      const description = await control.evaluate(describeControl);
      const bounds = await control.boundingBox();
      assert.ok(bounds && bounds.height >= minimumHeight, description);
    }
    await page.screenshot({ path: `/tmp/p3-13-budgets-${width}.png`, fullPage: true });
  }
}

/** Keep a refused draft editable and verify the corrected euro amount reaches the budget service. */
export async function checkSpendingEditor(page: Page, store: Pick<EventStore, 'head'>)
{
  const organisationNavigation = page.getByRole('navigation', {
    name: 'Organisation settings', exact: true,
  });
  const spendingLink = organisationNavigation.getByRole('link', { name: 'Spending', exact: true });
  await spendingLink.click();
  const heading = page.getByRole('heading', { name: 'AI & spending', exact: true });
  await heading.waitFor();
  const edit = page.getByRole('button', { name: 'Edit limits' });
  await edit.click();
  const monthly = page.getByLabel('Monthly limit (EUR)');
  const draft = '300.00';
  await monthly.fill(draft);
  // Simulate a stale directory entry. Both saves still go to the real budget service.
  await page.route('**/api/org/models/scope-choices?*', formerGroup, { times: 1 });
  const payment = page.getByText('Payment settings', { exact: true });
  await payment.click();
  const payer = page.getByLabel('Default paying group for new personal work');
  await payer.selectOption({ label: formerName });
  const save = page.getByRole('button', { name: 'Save budget' });
  const beforeRefusal = await store.head('budget-test');
  const budgetRefused = page.waitForResponse(isBudgetPost);
  await save.click();
  const refusedResponse = await budgetRefused;
  assert.equal(refusedResponse.status(), 422);
  const expectedRefusal = { status: refused, reason: unavailable };
  const refusal = spendingChoiceRefusalSchema.parse(await refusedResponse.json());
  assert.deepEqual(refusal, expectedRefusal);
  const error = page.getByText(refusalText);
  await error.waitFor();
  assert.equal(await monthly.inputValue(), draft);
  assert.equal(await payer.inputValue(), formerId);
  assert.equal(await save.isEnabled(), true);
  assert.equal(await store.head('budget-test'), beforeRefusal);
  await payer.selectOption({ label: 'Current default' });
  const budgetSaved = page.waitForResponse(isBudgetPost);
  await save.click();
  const savedBudget = await budgetSaved;
  assert.equal(savedBudget.status(), 200);
  const request = savedBudget.request();
  const command = budgetCommandSchema.parse(request.postDataJSON());
  const saved = expect(command);
  saved.toMatchObject({ ceilingCents: 30000, defaultPayingGroupId: 'installation-default' });
  const confirmation = page.getByText('Budget saved');
  await confirmation.waitFor();
  await checkLayout(page, monthly, payer);
}
