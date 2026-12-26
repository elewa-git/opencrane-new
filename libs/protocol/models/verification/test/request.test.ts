/** @file Keep free checks separate from paid provider tests and pin the signed field order. */
import { assert, it } from 'vitest';

import { providerVerificationSchema } from '@opencrane/protocol-models-verification/request';

const reviewed = { providerId: 'provider1', commandId: 'check1', expectedRevision: 1 };
const wireChecks = { Paid: 'test', Connection: 'reachability', Skip: 'skip' } as const;
const paid = { action: wireChecks.Paid, model: 'gpt-test', priceTableId: 'prices1', consent: true };
const freeActions = [wireChecks.Connection, wireChecks.Skip];

/** Reject a price or consent field that could make a free check look like a paid one. */
function freeChecks()
{
  for (const action of freeActions)
  {
    const free = { ...reviewed, action };
    const actual = providerVerificationSchema.parse(free);
    assert.deepEqual(actual, free);
    const mixed = { ...free, consent: true };
    const result = providerVerificationSchema.safeParse(mixed);
    assert.isFalse(result.success);
  }
}

/** Preserve the order that the settings API signs even if the browser sent fields in another order. */
function paidCheck()
{
  const request = { ...paid, ...reviewed };
  const parsed = providerVerificationSchema.parse(request);
  const keys = Object.keys(parsed);
  assert.deepEqual(keys, [
    'providerId', 'commandId', 'expectedRevision', 'action', 'model', 'priceTableId', 'consent',
  ]);
}

/** Refuse an unpriced model, invalid revision or payment without explicit agreement. */
function refuseIncompleteTests()
{
  const request = { ...reviewed, ...paid };
  const changes = [
    { consent: false }, { consent: undefined }, { priceTableId: '' }, { model: '' },
    { expectedRevision: 0 }, { expectedRevision: 1.5 }, { prompt: 'other text' },
  ];
  for (const change of changes)
  {
    const attempt = { ...request, ...change };
    const result = providerVerificationSchema.safeParse(attempt);
    assert.isFalse(result.success);
  }
}

it('accepts free checks without payment fields', freeChecks);
it('keeps the signed field order of a priced command', paidCheck);
it('refuses incomplete or altered paid checks', refuseIncompleteTests);
