/** @file Compare the local provider response with the saved check and settled charge. */

import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { readFile, readdir } from 'node:fs/promises';
import { expect, it } from 'vitest';

import { localUsageReporter } from '@opencrane/budgets-settlement/usage';
import { providerSecretRef } from '@opencrane/models/providers';
import { ingestUsage } from '@opencrane/models/gateway';
import { messageObjectSchema } from '@opencrane/protocol-json';

import { HttpMethod } from '../../../conversations/examples.ts';
import { ProviderExample } from '../examples.ts';
import {
  secretDirectory, actor, useProviderServices,
} from '../../../support/models/providers/installation.ts';
import {
  request, verificationInput, preparesVerificationProvider, received,
} from '../../../support/models/providers/requests.ts';
import { upstreamReplies } from '../../../support/models/providers/upstream.ts';
import { rotatePrimary } from '../../../support/models/providers/primary.ts';
import { VerificationExample } from '../../../support/models/providers/examples.ts';

useProviderServices();

const upstreamFailureCases = [
  { action: ProviderExample.Reachability, status: 401, outcome: ProviderExample.Fail },
  { action: ProviderExample.Reachability, status: 403, outcome: ProviderExample.Fail },
  { action: ProviderExample.Reachability, status: 429, outcome: VerificationExample.Unconfirmed },
  { action: ProviderExample.Reachability, status: 500, outcome: VerificationExample.Unconfirmed },
  { action: ProviderExample.Reachability, status: 503, outcome: VerificationExample.Unconfirmed },
  { action: VerificationExample.PaidTest, status: 401, outcome: ProviderExample.Fail, settledCents: 0 },
  { action: VerificationExample.PaidTest, status: 403, outcome: ProviderExample.Fail, settledCents: 0 },
  { action: VerificationExample.PaidTest, status: 429, outcome: ProviderExample.Fail, settledCents: 0 },
  { action: VerificationExample.PaidTest, status: 500, outcome: VerificationExample.Unconfirmed,
    settledCents: undefined },
  { action: VerificationExample.PaidTest, status: 503, outcome: VerificationExample.Unconfirmed,
    settledCents: undefined },
] as const;

/** Compare each upstream refusal with the saved outcome and charge. */
async function recordsUpstreamFailure(scenario: (typeof upstreamFailureCases)[number])
{
  const commandId = `upstream-${scenario.action}-${scenario.status}`;
  await preparesVerificationProvider(commandId);
  const input = verificationInput(commandId, scenario.action);
  upstreamReplies.failure = scenario.status;
  const before = upstreamReplies.calls;
  try {
    const response = await request(HttpMethod.Write, `/api/org/providers/${commandId}/verify`, input);
    assert.equal(response.statusCode, 200);
    assert.equal(upstreamReplies.calls - before, 1);
    const status = await request(HttpMethod.Read, `/api/org/providers/${commandId}/changes/${commandId}`);
    const jsonCheck = expect(received(status));
    jsonCheck.toMatchObject({ outcome: scenario.outcome });
    if (scenario.action === VerificationExample.PaidTest) {
      const reservation = actor.state.reservations.at(-1);
      assert.equal(reservation?.settledCents, scenario.settledCents);
    }
  } finally {
    upstreamReplies.failure = 0;
  }
}
it.each(upstreamFailureCases)(
  'an upstream $status during $action records $outcome with appropriate settlement',
  recordsUpstreamFailure,
);

/** Count unexpected attempts to follow a provider redirect. */
function countRedirectTarget(req: import('node:http').IncomingMessage,
  res: import('node:http').ServerResponse)
{
  upstreamReplies.redirects++;
  req.resume();
  res.writeHead(401);
  res.end('{}');
}

/** Require a fixed uncertain outcome without sending credentials elsewhere. */
async function recordsRedirectAsUnknown(action: typeof ProviderExample.Reachability | typeof VerificationExample.PaidTest)
{
  const commandId = `redirect-${action}`;
  await preparesVerificationProvider(commandId);
  const target = createServer(countRedirectTarget);
  target.listen(0, '127.0.0.1');
  await once(target, 'listening');
  const address = target.address();
  if (!address || typeof address === 'string')
    throw new Error('Missing redirect target');
  upstreamReplies.redirect = `http://127.0.0.1:${address.port}/v1/models`;
  const targetHitsBefore = upstreamReplies.redirects;
  try {
    const input = verificationInput(commandId, action);
    const response = await request(HttpMethod.Write, `/api/org/providers/${commandId}/verify`, input);
    assert.equal(response.statusCode, 200);
    // The redirect target must never be called: it would receive our check token.
    assert.equal(upstreamReplies.redirects, targetHitsBefore);
    const status = await request(HttpMethod.Read, `/api/org/providers/${commandId}/changes/${commandId}`);
    const jsonCheck = expect(received(status));
    jsonCheck.toMatchObject({ outcome: VerificationExample.Unconfirmed });
  } finally {
    upstreamReplies.redirect = VerificationExample.Empty;
    target.close();
  }
}
it.each([ProviderExample.Reachability, VerificationExample.PaidTest] as const)(
  'an upstream redirect during %s is never followed and records unknown',
  recordsRedirectAsUnknown);

/** Keep an invalid list distinct from rejection of the credential. */
async function recordsUnexpectedModelListAsUnknown()
{
  const commandId = 'unexpected-model-list';
  await preparesVerificationProvider(commandId);
  upstreamReplies.unexpectedBody = true;
  try {
    const input = verificationInput(commandId, ProviderExample.Reachability);
    const response = await request(HttpMethod.Write, `/api/org/providers/${commandId}/verify`, input);
    assert.equal(response.statusCode, 200);
    const status = await request(HttpMethod.Read, `/api/org/providers/${commandId}/changes/${commandId}`);
    const jsonCheck = expect(received(status));
    jsonCheck.toMatchObject({ outcome: VerificationExample.Unconfirmed });
  } finally {
    upstreamReplies.unexpectedBody = false;
  }
}
it('a reply that is not a model list records unknown, not a rejected key',
  recordsUnexpectedModelListAsUnknown);

/** Check the Gateway log retains only the authentication failures. */
async function recordsNoFakeGatewayObservations()
{
  // Exercise both provider endpoints. Only the two authentication failures may add usage.
  await rotatePrimary();
  for (const scenario of upstreamFailureCases) {
    if (scenario.status === 401)
      await recordsUpstreamFailure(scenario);
  }
  let usage: string = VerificationExample.Empty;
  try {
    usage = await readFile(`${secretDirectory}/usage.jsonl`, 'utf8');
  } catch (error) {
    const errorCheck = expect(error);
    errorCheck.toMatchObject({ code: 'ENOENT' });
  }
  const content = usage.trim();
  const lines = content.split('\n');
  assert.equal(lines.length, 2);
  for (const line of lines) {
    const parseCheck = expect(messageObjectSchema.parse(JSON.parse(line)));
    parseCheck.toMatchObject({ outcome: VerificationExample.Error,
      reason: VerificationExample.RejectedToken });
  }
  const usageReporter = localUsageReporter(actor);
  await ingestUsage(usageReporter, `${secretDirectory}/usage.jsonl`);
  const files = await readdir(secretDirectory);
  const filesCheck = expect(files);
  const oldReference = providerSecretRef('acme', ProviderExample.Primary, 'save-primary');
  filesCheck.not.toContain(oldReference.slice(16));
}
it('provider checks retain only 401 gateway audit rows',
  recordsNoFakeGatewayObservations);
