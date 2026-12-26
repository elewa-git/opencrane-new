/** @file Keep private provider data and unconfirmed verification claims out of settings. */
import assert from 'node:assert/strict';

import { it } from 'vitest';

import { verificationReply } from '../src/verification.ts';

const providerId = 'primary';
const revision = 7;
const refused = 'refused';
const appended = 'appended';
const requested = 'provider.verification_requested';
const recorded = 'provider.verification_recorded';
const unknownPrice = 'unknown_price';
const refusal = { status: refused };
const receipt = {
  status: appended,
  providerId,
  revision,
  sequence: 12,
  operation: requested,
  changeId: 'saved-change',
};

/** Return only the receipt associated with the reviewed connection. */
async function savedRequest()
{
  const wire = { ...receipt, key: 'private', extra: { prompt: 'private' } };
  const reply = Response.json(wire);
  const result = await verificationReply(reply, providerId, revision);
  assert.deepEqual(result, receipt);
}

/** Do not let a different operation, provider or revision confirm the requested change. */
async function wrongRequest()
{
  const cases = [
    { ...receipt, providerId: 'other' },
    { ...receipt, revision: 6 },
    { ...receipt, operation: recorded },
    { ...receipt, sequence: 0 },
    { ...receipt, changeId: '' },
    { status: appended },
    refusal,
  ];
  for (const body of cases)
  {
    const response = Response.json(body);
    const result = verificationReply(response, providerId, revision);
    await assert.rejects(result);
  }
}

/** Preserve the one helpful refusal and suppress private diagnostics. */
async function refusedRequest()
{
  for (const status of [400, 402, 403, 409, 503])
  {
    const body = { ...refusal, diagnostic: 'private' };
    const response = Response.json(body, { status });
    const result = await verificationReply(response, providerId, revision);
    assert.deepEqual(result, refusal);
  }
  const unpriced = { ...refusal, reason: unknownPrice };
  const reply = Response.json(unpriced, { status: 403 });
  const parsed = await verificationReply(reply, providerId, revision);
  assert.deepEqual(parsed, unpriced);
}

/** Treat a success on an error path or an unexpected status as a lost reply. */
async function unconfirmedRequest()
{
  const invalid = [
    Response.json(receipt, { status: 409 }),
    Response.json(refusal, { status: 302 }),
    Response.json(receipt, { status: 201 }),
    new Response('malformed'),
  ];
  for (const response of invalid)
  {
    const result = verificationReply(response, providerId, revision);
    await assert.rejects(result);
  }
}

it('returns the saved request without private fields', savedRequest);
it('requires the original provider revision and operation', wrongRequest);
it('returns public refusal details only', refusedRequest);
it('does not turn an invalid reply into a successful check', unconfirmedRequest);
