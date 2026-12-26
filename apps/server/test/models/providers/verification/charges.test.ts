/** @file Measure paid checks and verify which calls can run after a spending refusal. */

import assert from 'node:assert/strict';
import { expect, it, vi } from 'vitest';

import { providerSecretRef } from '@opencrane/models/providers';
import { pgDb } from '@opencrane/projections/postgres';
import { providers, readProviders } from '@opencrane/projections/providers';

import { AccessRole, HttpMethod } from '../../../conversations/examples.ts';
import { ProviderExample, BindingExample } from '../examples.ts';
import {
  dbs, runner, secrets, actor, useProviderServices,
} from '../../../support/models/providers/installation.ts';
import {
  request, fetchUrl, received, readProvider,
} from '../../../support/models/providers/requests.ts';
import { upstreamReplies } from '../../../support/models/providers/upstream.ts';
import {
  reachPrimary, verifyPrimary, rotatePrimary, leaveUncertainCharge, reachSpendingLimit,
  keyHash, confirmPaidTest,
} from '../../../support/models/providers/primary.ts';
import { VerificationExample } from '../../../support/models/providers/examples.ts';

useProviderServices();

/** Charge a paid check only once when the client repeats its command. */
async function runsPricedTestOnce()
{
  await reachPrimary();
  await confirmPaidTest();
}
it('settles a consented gateway test once without a precharge',
  runsPricedTestOnce);

/** Reject incomplete or stale payment terms before contacting the provider. */
async function rejectsUnknownPriceAndMissingConsent()
{
  await verifyPrimary();
  const before = upstreamReplies.calls;
  const base = { commandId: 'denied-test', expectedRevision: 2, action: VerificationExample.PaidTest,
    model: 'not-in-registry', priceTableId: 'openai-2026-10-02-all-eur95',
    consent: true };
  assert.equal((await request(HttpMethod.Write, '/api/org/providers/primary/verify', base)).statusCode, 403);
  assert.equal((await request(HttpMethod.Write, '/api/org/providers/primary/verify',
    { ...base, model: BindingExample.Alternative, consent: false })).statusCode, 400);
  assert.equal((await request(HttpMethod.Write, '/api/org/providers/primary/verify',
    { ...base, model: BindingExample.Alternative, priceTableId: 'old' })).statusCode, 409);
  assert.equal(upstreamReplies.calls, before);
  assert.equal(actor.state.reservations.length, 1);
}
it('refuses unknown tariffs, missing consent and a stale tariff before dispatch',
  rejectsUnknownPriceAndMissingConsent);

/** Withdraw the first key and its earlier verification evidence together. */
async function rotatesAndInvalidatesEvidence()
{
  await verifyPrimary();
  const key = 'fixture-rotated-key';
  const oldReference = providerSecretRef('acme', ProviderExample.Primary, 'save-primary');
  const rotated = await request(HttpMethod.Write, '/api/org/providers/primary/key',
    { commandId: 'rotate-primary', expectedRevision: 2, key });
  assert.equal(rotated.statusCode, 200);
  const discarded = expect(secrets.read(oldReference));
  await discarded.rejects.toMatchObject({ code: 'ENOENT' });
  await runner.run(providers);
  const responseCheck = expect(await readProvider('/api/org/providers/primary'));
  responseCheck.toMatchObject({
    rows: [{ revision: 3, status: VerificationExample.SavedWithoutCheck, saved: { revision: 3 } }] });
  const state = await readProviders(pgDb(dbs.queue), 'acme', ProviderExample.Primary);
  assert.equal(state[0]?.reachable, undefined);
  assert.equal(state[0]?.modelAnswer, undefined);
  const before = upstreamReplies.calls;
  assert.equal((await request(HttpMethod.Write, '/api/org/providers/primary/verify',
    { commandId: 'stale-check', action: ProviderExample.Reachability,
      expectedRevision: 2 })).statusCode, 409);
  assert.equal(upstreamReplies.calls, before);
  assert.equal((await request(HttpMethod.Write, '/api/org/providers/primary/verify',
    { commandId: 'fresh-rotated-check', expectedRevision: 3,
      action: ProviderExample.Reachability })).statusCode, 200);
  assert.equal(upstreamReplies.authorizationHash, keyHash('fixture-rotated-key'));
}
it('rotation invalidates old check evidence and refuses stale verification',
  rotatesAndInvalidatesEvidence);

/** Keep an unresolved charge when the provider cannot confirm the result. */
async function recordsUnknownCostWithoutRetry()
{
  await rotatePrimary();
  upstreamReplies.failure = 504;
  const input = { commandId: 'unknown-test', expectedRevision: 3, action: VerificationExample.PaidTest,
    model: BindingExample.Alternative, priceTableId: 'openai-2026-10-02-all-eur95',
    consent: true };
  const before = upstreamReplies.calls;
  assert.equal((await request(HttpMethod.Write, '/api/org/providers/primary/verify',
    input)).statusCode, 200);
  const original = await request(HttpMethod.Read, '/api/org/providers/primary/changes/unknown-test');
  const jsonCheck = expect(received(original));
  jsonCheck.toMatchObject({ outcome: VerificationExample.Unconfirmed, revision: 3 });
  await request(HttpMethod.Write, '/api/org/providers/primary/verify', input);
  assert.equal(upstreamReplies.calls - before, 1);
  assert.equal(actor.state.reservations[1]?.settledCents, undefined);
  upstreamReplies.failure = 0;
}
it('records an uncertain priced call and Check status never dispatches it again',
  recordsUnknownCostWithoutRetry);

/** Account for the final charge that crossed the limit before admitting another call. */
async function refusesBudgetBeforeGateway()
{
  await leaveUncertainCharge();
  await actor.configure({ scope: VerificationExample.Global, ceilingCents: 1, dailyCeilingCents: 1,
    setBy: AccessRole.Owner });
  const input = { commandId: 'budget-test', expectedRevision: 3, action: VerificationExample.PaidTest,
    model: BindingExample.Alternative, priceTableId: 'openai-2026-10-02-all-eur95',
    consent: true };
  // The earlier tiny charge and the uncertain attempt still leave room for one call.
  const overrun = { ...input, commandId: 'cross-limit' };
  const path = '/api/org/providers/primary/verify';
  const initial = upstreamReplies.calls;
  upstreamReplies.inputTokens = 120_000;
  try {
    assert.equal((await request(HttpMethod.Write, path, overrun)).statusCode, 200);
  } finally {
    upstreamReplies.inputTokens = 10;
  }
  assert.equal(upstreamReplies.calls, initial + 1);
  const atCheck = expect(actor.state.reservations.at(-1));
  atCheck.toMatchObject({ amountCents: 0, settledCents: 2 });
  const before = upstreamReplies.calls;
  assert.equal((await request(HttpMethod.Write, '/api/org/providers/primary/verify',
    input)).statusCode, 200);
  const responseCheck = expect(await readProvider('/api/org/providers/primary/changes/budget-test'));
  responseCheck
    .toMatchObject({ outcome: VerificationExample.BudgetRefused });
  assert.equal(upstreamReplies.calls, before);
  assert.equal(actor.state.reservations.length, 3);
  await runner.run(providers);
  const detail = await request(HttpMethod.Read, '/api/org/providers/primary');
  const jsonCheck = expect(received(detail));
  jsonCheck.toMatchObject({ rows: [{ status: VerificationExample.TestOverBudget }] });
}
it('settles the test that crosses the limit and blocks the next one without losing the key',
  refusesBudgetBeforeGateway);

/** Keep an unpaid reachability check available after a spending refusal. */
async function reachesProviderAfterPaidRefusal()
{
  await reachSpendingLimit();
  const before = upstreamReplies.calls;
  const checks = actor.state.reservations.length;
  const input = { commandId: 'free-after-limit', expectedRevision: 3, action: ProviderExample.Reachability };
  const response = await request(HttpMethod.Write, '/api/org/providers/primary/verify', input);
  assert.equal(response.statusCode, 200);
  const status = await request(HttpMethod.Read, '/api/org/providers/primary/changes/free-after-limit');
  const jsonCheck = expect(received(status));
  jsonCheck.toMatchObject({ outcome: ProviderExample.Pass });
  assert.equal(upstreamReplies.calls, before + 1);
  assert.equal(actor.state.reservations.length, checks);
}
it('keeps free reachability available after the paid test was refused',
  reachesProviderAfterPaidRefusal);

/** Apply the cost of a competing settled call before dispatch. */
async function budgetRefusalDuringAdmission()
{
  await reachSpendingLimit();
  await actor.configure({ scope: VerificationExample.Global, ceilingCents: 2, dailyCeilingCents: 2,
    setBy: AccessRole.Owner });
  const input = { commandId: 'last-check', expectedRevision: 3, action: VerificationExample.PaidTest,
    model: BindingExample.Alternative, priceTableId: 'openai-2026-10-02-all-eur95', consent: true };
  const path = '/api/org/providers/primary/verify';
  const originalFetch = globalThis.fetch;
  const before = upstreamReplies.calls;
  let raced = false;

  /** Settle the other call only after the first check reaches the Gateway. */
  async function settleFirst(resource: Parameters<typeof fetch>[0],
    options?: Parameters<typeof fetch>[1])
  {
    const url = fetchUrl(resource);
    if (!raced && url.endsWith('/providers/openai/test')) {
      raced = true;
      upstreamReplies.inputTokens = 120_000;
      try {
        const other = { ...input, commandId: 'settle-first' };
        await request(HttpMethod.Write, path, other);
      } finally {
        upstreamReplies.inputTokens = 10;
      }
    }
    return originalFetch(resource, options);
  }
  const gateway = vi.spyOn(globalThis, 'fetch');
  gateway.mockImplementation(settleFirst);
  try {
    assert.equal((await request(HttpMethod.Write, path, input)).statusCode, 200);
  } finally {
    gateway.mockRestore();
  }
  assert.equal(raced, true);
  assert.equal(actor.state.reservations.at(-1)?.settledCents, 2);
  const atCheck = expect(actor.state.reservations.at(-2));
  atCheck.toMatchObject({
    call: { turnId: 'last-check' }, outcome: VerificationExample.NotDispatched, settledCents: 0 });
  const status = await request(HttpMethod.Read, '/api/org/providers/primary/changes/last-check');
  const jsonCheck = expect(received(status));
  jsonCheck.toMatchObject({ outcome: VerificationExample.BudgetRefused });
  assert.equal((await request(HttpMethod.Write, path, input)).statusCode, 200);
  assert.equal(upstreamReplies.calls, before + 1);
}
it('reports a last-minute budget refusal when another test settles before dispatch',
  budgetRefusalDuringAdmission);
