/** @file Check the recorded result when the Gateway refuses or cannot dispatch a call. */

import assert from 'node:assert/strict';
import { beforeEach, expect, it, vi } from 'vitest';

import { providers } from '@opencrane/projections/providers';

import { AccessRole, HttpMethod } from '../../../conversations/examples.ts';
import { ProviderExample, BindingExample } from '../examples.ts';
import {
  runner, secrets, actor, useProviderServices,
} from '../../../support/models/providers/installation.ts';
import { request, fetchUrl, received } from '../../../support/models/providers/requests.ts';
import { upstreamReplies } from '../../../support/models/providers/upstream.ts';
import { replacePrimaryKey } from '../../../support/models/providers/primary.ts';
import { VerificationExample } from '../../../support/models/providers/examples.ts';

useProviderServices();
beforeEach(replacePrimaryKey);

const undispatchedCases = [
  { action: ProviderExample.Reachability, gatewayStatus: 403 },
  { action: ProviderExample.Reachability, gatewayStatus: 503 },
  { action: VerificationExample.PaidTest, gatewayStatus: 402 },
  { action: VerificationExample.PaidTest, gatewayStatus: 403 },
  { action: VerificationExample.PaidTest, gatewayStatus: 503 },
] as const;

/** Release any reservation when no command reached the provider. */
async function recordsUndispatchedCheck(
  scenario: (typeof undispatchedCases)[number],
)
{
  await actor.configure({ scope: VerificationExample.Global, ceilingCents: 100, dailyCeilingCents: 100,
    setBy: AccessRole.Owner });
  const commandId = `undispatched-${scenario.action}-${scenario.gatewayStatus}`;
  const input = { commandId, expectedRevision: 5, action: scenario.action,
    ...(scenario.action === VerificationExample.PaidTest ? { model: BindingExample.Alternative,
      priceTableId: 'openai-2026-10-02-all-eur95', consent: true } : {}) };
  const originalFetch = globalThis.fetch;

  /** Return a controlled refusal only for outbound provider checks. */
  async function refusedGateway(resource: Parameters<typeof fetch>[0],
    options?: Parameters<typeof fetch>[1])
  {
    const url = fetchUrl(resource);
    if (url.includes('/providers/openai/')) {
      return new Response('{}', { status: scenario.gatewayStatus });
    }
    return originalFetch(resource, options);
  }
  const gatewayRequest = vi.spyOn(globalThis, 'fetch');
  gatewayRequest.mockImplementation(refusedGateway);
  const before = upstreamReplies.calls;
  try {
    const response = await request(HttpMethod.Write, '/api/org/providers/primary/verify', input);
    assert.equal(response.statusCode, 200);
    const status = await request(HttpMethod.Read, `/api/org/providers/primary/changes/${commandId}`);
    const jsonCheck = expect(received(status));
    jsonCheck.toMatchObject({ outcome: VerificationExample.Unconfirmed });
    if (scenario.action === VerificationExample.PaidTest) {
      assert.equal(actor.state.reservations.at(-1)?.settledCents, 0);
    }
    assert.equal(upstreamReplies.calls, before);
  } finally {
    gatewayRequest.mockRestore();
  }
}
it.each(undispatchedCases)(
  'an undispatched $action check with gateway $gatewayStatus records unknown and releases money',
  recordsUndispatchedCheck,
);

/** Keep internal result identifiers out of public change status. */
async function rejectsInternalCommandLookalikes()
{
  const status = await request(HttpMethod.Read, '/api/org/providers/primary/changes/reach-primary-result');
  assert.equal(status.statusCode, 404);
}
it('a status read cannot mistake an internal result for a user command',
  rejectsInternalCommandLookalikes);

/** Resolve the operation from the path even when another path appears in the query. */
async function ignoresQueryStringsWhenRouting()
{
  const input = { commandId: 'query-reachability', expectedRevision: 5,
    action: ProviderExample.Reachability };
  const response = await request(HttpMethod.Write, '/api/org/providers/primary/verify?x=/key', input);
  assert.equal(response.statusCode, 200);
  const status = await request(HttpMethod.Read, '/api/org/providers/primary?x=/verify');
  assert.equal(status.statusCode, 200);
}
it('query strings cannot select a different provider handler', ignoresQueryStringsWhenRouting);

/**
 * Check the replacement key before testing an answer. Server can show a model outcome
 * only after a reachability check succeeds for this same credential revision.
 */
async function checkReplacementKey()
{
  const input = {
    commandId: 'check-replacement-key',
    expectedRevision: 5,
    action: ProviderExample.Reachability,
  };
  const response = await request(HttpMethod.Write, '/api/org/providers/primary/verify', input);
  assert.equal(response.statusCode, 200);
}

/** Retain the charge when the provider returns invalid JSON. */
async function recordsMalformedResponse()
{
  await checkReplacementKey();
  upstreamReplies.invalidJson = true;
  const input = { commandId: 'malformed-test', expectedRevision: 5, action: VerificationExample.PaidTest,
    model: BindingExample.Alternative, priceTableId: 'openai-2026-10-02-all-eur95',
    consent: true };
  try {
    const response = await request(HttpMethod.Write, '/api/org/providers/primary/verify', input);
    assert.equal(response.statusCode, 200);
    const status = await request(HttpMethod.Read, '/api/org/providers/primary/changes/malformed-test');
    const jsonCheck = expect(received(status));
    jsonCheck.toMatchObject({ outcome: VerificationExample.Unconfirmed });
    assert.equal(actor.state.reservations.at(-1)?.settledCents, undefined);
    await runner.run(providers);
    const detail = await request(HttpMethod.Read, '/api/org/providers/primary');
    const subsequentReply = expect(received(detail));
    subsequentReply.toMatchObject({ rows: [{ status: VerificationExample.TestUnconfirmed }] });
  } finally {
    upstreamReplies.invalidJson = false;
  }
}
it('a non-JSON provider reply records unknown immediately and retains uncertain spend',
  recordsMalformedResponse);

/** Record a failed answer independently of its settled cost. */
async function reportsFailedModelTest()
{
  await checkReplacementKey();
  upstreamReplies.noAnswer = true;
  const input = { commandId: 'failed-model-test', expectedRevision: 5, action: VerificationExample.PaidTest,
    model: BindingExample.Alternative, priceTableId: 'openai-2026-10-02-all-eur95',
    consent: true };
  try {
    const response = await request(HttpMethod.Write, '/api/org/providers/primary/verify', input);
    assert.equal(response.statusCode, 200);
    await runner.run(providers);
    const detail = await request(HttpMethod.Read, '/api/org/providers/primary');
    const jsonCheck = expect(received(detail));
    jsonCheck.toMatchObject({ rows: [{ status: VerificationExample.TestFailed,
      modelAnswer: { outcome: ProviderExample.Fail, settledCents: 1 } }] });
  } finally {
    upstreamReplies.noAnswer = false;
  }
}
it('a settled test without a model answer reports failed rather than not tested',
  reportsFailedModelTest);
const gatewayStepCases = [
  { action: ProviderExample.Reachability, failure: ProviderExample.Refused },
  { action: VerificationExample.PaidTest, failure: ProviderExample.Refused },
  { action: ProviderExample.Reachability, failure: BindingExample.Unavailable },
  { action: VerificationExample.PaidTest, failure: BindingExample.Unavailable },
] as const;

/** Exercise an altered command or a failed credential read at the real Gateway. */
async function recordsRealGatewayStepFailure(scenario: (typeof gatewayStepCases)[number])
{
  const commandId = `real-gateway-${scenario.action}-${scenario.failure}`;
  const input = { commandId, expectedRevision: 5, action: scenario.action,
    ...(scenario.action === VerificationExample.PaidTest ? { model: BindingExample.Alternative,
      priceTableId: 'openai-2026-10-02-all-eur95', consent: true } : {}) };
  const originalFetch = globalThis.fetch;
  let gatewayStatus: number | undefined;

  /** Change one field in transit to verify that the signed request is checked. */
  async function changeGatewayCommand(resource: Parameters<typeof fetch>[0],
    options?: Parameters<typeof fetch>[1])
  {
    const url = fetchUrl(resource);
    if (scenario.failure === ProviderExample.Refused && url.includes('/providers/openai/')) {
      let changedUrl = url;
      let changedOptions = options;
      if (scenario.action === ProviderExample.Reachability) {
        changedUrl = changedUrl.replace('/providers/openai/', '/providers/anthropic/');
      } else {
        const changedBody = { model: BindingExample.Alternative, input: 'Changed fixture prompt.' };
        changedOptions = { ...options, body: JSON.stringify(changedBody) };
      }
      const response = await originalFetch(changedUrl, changedOptions);
      gatewayStatus = response.status;
      return response;
    }
    return originalFetch(resource, options);
  }
  const gatewayRequest = vi.spyOn(globalThis, 'fetch');
  gatewayRequest.mockImplementation(changeGatewayCommand);
  const secretRead = vi.spyOn(secrets, 'read');
  if (scenario.failure === BindingExample.Unavailable) {
    secretRead.mockRejectedValue(new Error('fixture-unreadable-secret-store'));
  }
  const before = upstreamReplies.calls;
  try {
    const response = await request(HttpMethod.Write, '/api/org/providers/primary/verify', input);
    assert.equal(response.statusCode, 200);
    const status = await request(HttpMethod.Read, `/api/org/providers/primary/changes/${commandId}`);
    const jsonCheck = expect(received(status));
    jsonCheck.toMatchObject({ outcome: VerificationExample.Unconfirmed });
    assert.equal(upstreamReplies.calls, before);
    if (scenario.action === VerificationExample.PaidTest) {
      assert.equal(actor.state.reservations.at(-1)?.settledCents, 0);
    }
    if (scenario.failure === ProviderExample.Refused) {
      assert.equal(gatewayStatus, 403);
      const secretReadCheck = expect(secretRead);
      secretReadCheck.not.toHaveBeenCalled();
    }
  } finally {
    secretRead.mockRestore();
    gatewayRequest.mockRestore();
  }
}
it.each(gatewayStepCases)(
  'the real gateway records unknown for an undispatched $action check when $failure',
  recordsRealGatewayStepFailure,
);
