import { expect, it } from 'vitest';
import { budgetChoicesQuerySchema, budgetCommandSchema } from '../src/budgets.ts';
import { effectDetailResponseSchema, effectListResponseSchema } from '../src/effects.ts';

const effect = {
  permitId: 'permit-1',
  reservationId: 'permit-1',
  reservedAt: '2026-10-05T08:00:00.000Z',
  reservedCents: 120,
  settledCents: null,
  model: 'model-a',
  priceTableId: 'anthropic-2026.10',
  sequence: 3,
  state: 'outcome_unknown',
  label: 'Outcome unknown',
  conflict: false,
  reasons: ['settle_timeout'],
  observations: [],
  resolution: null,
};

it('accepts price table ids that contain a version dot', () => {
  const response = effectListResponseSchema.parse({
    effects: [effect],
  });

  expect(response.effects[0]?.priceTableId).toBe('anthropic-2026.10');
});

const receipt = { changeRef: 'saved-change', eventId: 'saved-event', position: 4,
  time: '2026-10-05T08:01:00.000Z', resolvedBy: 'owner', outcome: 'settled', settledCents: 60 };

/** Older records need neither an original receipt nor a replacement field. */
function acceptsOriginalReceipt(resolutionReceipt: typeof receipt | null | undefined)
{
  const detail = { ...effect, csrf: 'session-check', resolutionReceipt };
  expect(effectDetailResponseSchema.parse(detail)).toEqual(detail);
}
it.each([receipt, null, undefined])('accepts an original detail receipt: %s', acceptsOriginalReceipt);

function refusesUnsafeReceipt(settledCents: number) {
  const resolutionReceipt = { ...receipt, settledCents };
  const detail = { ...effect, csrf: 'session-check', resolutionReceipt };
  expect(effectDetailResponseSchema.safeParse(detail).success).toBe(false);
}
it.each([-1, 0.5, Number.MAX_SAFE_INTEGER + 1])('rejects unsafe receipt cents: %s',
  refusesUnsafeReceipt);

function refusesPrivateReceiptFields() {
  const resolutionReceipt = { ...receipt, evidence: 'Private evidence canary' };
  const detail = { ...effect, csrf: 'session-check', resolutionReceipt };
  expect(effectDetailResponseSchema.safeParse(detail).success).toBe(false);
}
it('rejects extra private fields in a resolution receipt', refusesPrivateReceiptFields);

/** Pin the server's four spending states independently of the named choices. */
function readChargeStates()
{
  for (const state of ['outcome_unknown', 'resolution_pending', 'settled', 'released'])
  {
    const row = { ...effect, state };
    expect(effectListResponseSchema.parse({ effects: [row] })).toEqual({ effects: [row] });
  }
  const reasons = [
    'settle_timeout', 'computer_lost', 'unknown_tariff', 'missing_usage', 'transport_failure',
  ];
  const observations = [
    { outcome: 'success', eventId: 'charged', costCents: 20 },
    { outcome: 'error', eventId: 'failed', costCents: 0 },
  ];
  const reported = { ...effect, reasons, observations };
  expect(effectListResponseSchema.parse({ effects: [reported] })).toEqual({ effects: [reported] });
  const invalid = { ...effect, state: 'confirmed' };
  expect(effectListResponseSchema.safeParse({ effects: [invalid] }).success).toBe(false);
}

/** Keep a provider receipt separate from proof that a call was never sent. */
function checkChargeEvidence()
{
  const source = { reference: 'record-1', digest: 'a'.repeat(64) };
  const paid = { ...source, kind: 'provider_receipt', amountCents: 120 };
  const absent = { ...source, kind: 'dispatch_record', notDispatched: true };
  const accepted = { outcome: 'settled', settledCents: 120, evidence: [paid] };
  const released = { outcome: 'released', settledCents: 0, evidence: [absent] };
  for (const resolution of [accepted, released])
  {
    const row = { ...effect, resolution, csrf: 'session-check' };
    expect(effectDetailResponseSchema.parse(row)).toEqual(row);
  }
  const extra = { ...absent, amountCents: 0 };
  const resolution = { ...released, evidence: [extra] };
  const invalid = { ...effect, resolution, csrf: 'session-check' };
  expect(effectDetailResponseSchema.safeParse(invalid).success).toBe(false);
}

/** Only a group or an assistant needs a named choice. */
function checkBudgetScopes()
{
  const budget = { commandId: 'budget', expectedSequence: 5, ceilingCents: 0 };
  const global = { ...budget, scope: 'global', dailyCeilingCents: 10 };
  expect(budgetCommandSchema.parse(global)).toEqual(global);
  expect(budgetChoicesQuerySchema.safeParse({ kind: 'global' }).success).toBe(false);
  for (const scope of ['paying_group', 'assistant'])
  {
    const choice = { ...budget, scope, scopeId: 'payer' };
    expect(budgetCommandSchema.parse(choice)).toEqual(choice);
    expect(budgetCommandSchema.safeParse({ ...budget, scope }).success).toBe(false);
    expect(budgetChoicesQuerySchema.parse({ kind: scope }).kind).toBe(scope);
  }
  expect(budgetCommandSchema.safeParse({ ...budget, scope: 'member' }).success).toBe(false);
}

it('keeps the four spending states and rejects other values', readChargeStates);
it('keeps recorded receipts and unsent call evidence distinct', checkChargeEvidence);
it('distinguishes organisation limits from named payers', checkBudgetScopes);
