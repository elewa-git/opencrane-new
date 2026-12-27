/** @file Verify that provider usage changes a reservation once during outages and writer changes. */

import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

import { expect } from 'vitest';

import { until } from '@opencrane/authz/testing';
import { totals } from '@opencrane/budgets-replay/totals';
import { localUsageReporter } from '@opencrane/budgets-settlement/usage';
import { history } from '@opencrane/event-store/event-history';

import { ingestUsage } from '../../../src/admission/gateway.ts';
import { BudgetActor } from '../../../src/budgets/actor.ts';
import { fixture } from '../../fixture.ts';

import type { UsageFixture } from './fixture.types.ts';
import { interruptAppends, securityAlert, silo } from './reports.ts';

const sol = 'gpt-6.1-sol';
const budgetSubject = 'budget-test';
const budgetSettled = 'budget.settled';
const effectObserved = 'effect.observed';
const uncertainEffect = 'effect.uncertain';
const alertUnavailable = 'Alert unavailable';
const spendingCap = 'spending cap';
const effectMissing = 'Effect not recorded';
const replacedWriter = 'lost its fence';

/** Confirm that neither an outage nor repeated delivery saved a second charge. */
async function checkSingleSettlement(setup: UsageFixture)
{
  const rows = await history(setup.nats.store, budgetSubject, silo);
  let settlements = 0;
  for (const row of rows)
  {
    if (row.event.type === budgetSettled)
      settlements++;
  }
  assert.equal(settlements, 1);
}

/** Reject a second call even when the first charge could not raise its usual security alert. */
export async function settleWithoutAlert()
{
  const setup = await fixture(2, 2, false, sol);
  try
  {
    await setup.runtime.stop();
    setup.usage(300_000, 0, 128);
    assert.equal((await setup.call()).status, 200);
    const reservation = setup.actor.state.reservations[0]!;
    const eventId = reservation.id + ':' + effectObserved;

    /** Wait for one observation on the original permit before interrupting alert writes. */
    async function recordedEffect()
    {
      const usageReporter = localUsageReporter(setup.actor);
      await ingestUsage(usageReporter, setup.options.usageFile);
      const effects = await history(setup.nats.store, `effect-${reservation.id}`, silo);
      return effects.length === 1;
    }

    await until(recordedEffect);
    const outage = interruptAppends(setup, securityAlert, alertUnavailable);
    try
    {
      await setup.actor.settleRecorded(reservation.id, eventId);
      const balance = expect(totals(setup.actor.state, setup.actor.now()));
      balance.toMatchObject({ todayCents: 115, monthCents: 115, reservedCents: 0 });
      assert.equal((await setup.call()).status, 402);
    }
    finally
    {
      outage.mockRestore();
    }
    const recovered = new BudgetActor(setup.nats.store, silo, setup.actor.now);
    await recovered.start();
    await recovered.settleRecorded(reservation.id, eventId);
    await recovered.settleRecorded(reservation.id, eventId);
    const denied = expect(recovered.beginCall(reservation.call));
    await denied.rejects.toThrow(spendingCap);
    await checkSingleSettlement(setup);
    const alerts = await history(setup.nats.store, `security-${reservation.id}`, silo);
    assert.equal(alerts.length, 0);
    assert.equal(setup.received(), 1);
  }
  finally
  {
    await setup.close();
  }
}

/** Replace the writer and check both a missing effect and a repeated valid effect. */
export async function retrySettlement()
{
  const setup = await fixture();
  try
  {
    await setup.runtime.stop();
    assert.equal((await setup.call()).status, 200);

    /** Read the current reservation and wait until the provider observation is durable. */
    async function recordedEffect()
    {
      const usageReporter = localUsageReporter(setup.actor);
      await ingestUsage(usageReporter, setup.options.usageFile);
      const reservation = setup.actor.state.reservations[0]!;
      const effects = await history(setup.nats.store, `effect-${reservation.id}`, silo);
      return effects.length > 0;
    }

    await until(recordedEffect);
    assert.equal(totals(setup.actor.state).reservedCents, 0);
    const reservation = setup.actor.state.reservations[0]!;
    const missing = expect(setup.actor.settleRecorded(reservation.id, randomUUID()));
    await missing.rejects.toThrow(effectMissing);
    const reports = await history(setup.nats.store, `effect-${reservation.id}`, silo);
    const effect = reports[0]!.event;
    const replacement = new BudgetActor(setup.nats.store, silo);
    await replacement.start();
    const oldWriter = expect(setup.actor.settle(effect));
    await oldWriter.rejects.toThrow(replacedWriter);
    assert.equal(totals(setup.actor.state).reservedCents, 0);
    await replacement.settle(effect);
    await replacement.settle(effect);
    assert.equal(totals(replacement.state).reservedCents, 0);
    await checkSingleSettlement(setup);
  }
  finally
  {
    await setup.close();
  }
}

/** Keep an ambiguous call visible when the writer expires the permit after a restart. */
export async function retainUncertainCall(status: number)
{
  const setup = await fixture(1, 1);
  try
  {
    setup.reject(status);
    assert.ok((await setup.call()).status >= 400);
    await setup.restart();
    const usageReporter = localUsageReporter(setup.actor);
    await ingestUsage(usageReporter, setup.options.usageFile);
    setup.advance();
    await setup.actor.expire();
    const reservation = setup.actor.state.reservations[0]!;
    const effects = await history(setup.nats.store, `effect-${reservation.id}`, silo);
    assert.equal(effects.length, 1);
    assert.equal(effects[0]?.event.type, uncertainEffect);
    assert.equal(totals(setup.actor.state).reservedCents, 0);
  }
  finally
  {
    await setup.close();
  }
}
