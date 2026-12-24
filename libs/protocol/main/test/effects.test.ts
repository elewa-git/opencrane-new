import { assert, it } from 'vitest';

import {
  effectDetailResponseSchema, effectListResponseSchema, resolutionConflictSchema,
} from '../src/effects.ts';

// Use values from saved replies so a change to the contract cannot alter the tests.
const recordedCall = {
  Unknown: 'outcome_unknown',
  Pending: 'resolution_pending',
  Charged: 'settled',
  Released: 'released',
  Unsupported: 'confirmed',
} as const;

const observation = {
  Success: 'success',
  Error: 'error',
} as const;

const evidence = {
  Provider: 'provider_receipt',
  Unsent: 'dispatch_record',
} as const;

const reviewReason = {
  Timeout: 'settle_timeout',
  Lost: 'computer_lost',
  NoPrice: 'unknown_tariff',
  MissingUsage: 'missing_usage',
  Transport: 'transport_failure',
} as const;

const effect = {
  permitId: 'permit-1',
  reservationId: 'permit-1',
  reservedAt: '2026-10-05T08:00:00.000Z',
  reservedCents: 120,
  settledCents: null,
  model: 'model-a',
  priceTableId: 'anthropic-2026.10',
  sequence: 3,
  state: recordedCall.Unknown,
  label: 'Outcome unknown',
  conflict: false,
  reasons: [reviewReason.Timeout],
  observations: [],
  resolution: null,
};

function acceptsVersionedPriceTable()
{
  const response = effectListResponseSchema.parse({
    effects: [effect],
  });

  assert.strictEqual(response.effects[0]?.priceTableId, 'anthropic-2026.10');
}
it('accepts price table ids that contain a version dot', acceptsVersionedPriceTable);

const receipt = {
  changeRef: 'saved-change', eventId: 'saved-event', position: 4,
  time: '2026-10-05T08:01:00.000Z', resolvedBy: 'owner', outcome: recordedCall.Charged,
  settledCents: 60,
};

/** Older records need neither an original receipt nor a replacement field. */
function acceptsOriginalReceipt(resolutionReceipt: typeof receipt | null | undefined)
{
  const detail = { ...effect, csrf: 'session-check', resolutionReceipt };
  assert.deepEqual(effectDetailResponseSchema.parse(detail), detail);
}
const receiptExamples = it.each([receipt, null, undefined]);
receiptExamples('accepts an original detail receipt: %s', acceptsOriginalReceipt);

function refusesUnsafeReceipt(settledCents: number)
{
  const resolutionReceipt = { ...receipt, settledCents };
  const detail = { ...effect, csrf: 'session-check', resolutionReceipt };
  assert.isFalse(effectDetailResponseSchema.safeParse(detail).success);
}
const unsafeAmounts = it.each([-1, 0.5, Number.MAX_SAFE_INTEGER + 1]);
unsafeAmounts('rejects unsafe receipt cents: %s', refusesUnsafeReceipt);

function refusesPrivateReceiptFields()
{
  const resolutionReceipt = { ...receipt, evidence: 'Private evidence canary' };
  const detail = { ...effect, csrf: 'session-check', resolutionReceipt };
  assert.isFalse(effectDetailResponseSchema.safeParse(detail).success);
}
it('rejects extra private fields in a resolution receipt', refusesPrivateReceiptFields);

/** Pin the server's four spending states independently of the named choices. */
function readChargeStates()
{
  const supported = [
    recordedCall.Unknown, recordedCall.Pending, recordedCall.Charged, recordedCall.Released,
  ];
  for (const state of supported)
  {
    const row = { ...effect, state };
    assert.deepEqual(effectListResponseSchema.parse({ effects: [row] }), { effects: [row] });
  }
  const reasons = Object.values(reviewReason);
  const observations = [
    { outcome: observation.Success, eventId: 'charged', costCents: 20 },
    { outcome: observation.Error, eventId: 'failed', costCents: 0 },
  ];
  const reported = { ...effect, reasons, observations };
  const summary = { effects: [reported] };
  assert.deepEqual(effectListResponseSchema.parse(summary), summary);
  const invalid = { ...effect, state: recordedCall.Unsupported };
  assert.isFalse(effectListResponseSchema.safeParse({ effects: [invalid] }).success);
}

/** Keep a provider receipt separate from proof that a call was never sent. */
function checkChargeEvidence()
{
  const source = { reference: 'record-1', digest: 'a'.repeat(64) };
  const paid = { ...source, kind: evidence.Provider, amountCents: 120 };
  const absent = { ...source, kind: evidence.Unsent, notDispatched: true } as const;
  const accepted = { outcome: recordedCall.Charged, settledCents: 120, evidence: [paid] };
  const released = { outcome: recordedCall.Released, settledCents: 0, evidence: [absent] };
  for (const resolution of [accepted, released])
  {
    const row = { ...effect, resolution, csrf: 'session-check' };
    assert.deepEqual(effectDetailResponseSchema.parse(row), row);
  }
  const extra = { ...absent, amountCents: 0 };
  const resolution = { ...released, evidence: [extra] };
  const invalid = { ...effect, resolution, csrf: 'session-check' };
  assert.isFalse(effectDetailResponseSchema.safeParse(invalid).success);
}

it('keeps the four spending states and rejects other values', readChargeStates);
it('keeps recorded receipts and unsent call evidence distinct', checkChargeEvidence);

function checkResolutionConflict()
{
  const hold = 'held';
  const response = { status: hold, explanation: 'more information needed' };
  assert.deepEqual(resolutionConflictSchema.parse(response), { status: hold });
  assert.isFalse(resolutionConflictSchema.safeParse({ status: 409 }).success);
  assert.isFalse(resolutionConflictSchema.safeParse({}).success);
}

it('accepts a conflict only with a status and returns just that status', checkResolutionConflict);
