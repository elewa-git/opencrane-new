/** @file Check the reference to a spending stop when the writer refuses a turn. */
import { assert, it } from 'vitest';

import { budgetExhaustedDataSchema, budgetStopReasonSchema } from '../src/limits.ts';

const refusedWork = { conversationId: 'conversation', turnId: 'turn' };
const refusal = { stopId: 'existing-stop', work: refusedWork };

function acceptsStopReference()
{
  assert.deepEqual(budgetExhaustedDataSchema.parse(refusal), refusal);
}
it('accepts a refused turn with the existing stop it hit', acceptsStopReference);

// Keep these examples independent of the names used by the writer.
const payer = {
  Organisation: 'global',
  Group: 'paying_group',
  Assistant: 'assistant',
} as const;

const invalidRefusals = [
  { work: refusedWork },
  { stopId: '', work: refusedWork },
  { stopId: 'existing-stop' },
  { stopId: 'existing-stop', work: { conversationId: '', turnId: 'turn' } },
  { stopId: 'existing-stop', work: { conversationId: 'conversation', turnId: '' } },
  { stopId: 'existing-stop', work: { conversationId: 'conversation' } },
  { stopId: 'existing-stop', work: { turnId: 'turn' } },
  { ...refusal, scope: payer.Organisation },
  { ...refusal, reasons: [] },
  { ...refusal, undeclared: true },
  { stopId: 'existing-stop', work: { ...refusedWork, undeclared: true } },
];
function rejectsIncompleteOrMixedRefusal(payload: typeof invalidRefusals[number])
{
  assert.isFalse(budgetExhaustedDataSchema.safeParse(payload).success);
}
const refusals = it.each(invalidRefusals);
refusals('rejects an incomplete or mixed stop-reference record: %j', rejectsIncompleteOrMixedRefusal);

const period = { Day: 'daily', Month: 'monthly', Unsupported: 'weekly' } as const;
const causes = [
  'limit_reached', 'bound_refused', 'zero_ceiling', 'ceiling_lowered', 'legacy_exhaustion',
] as const;
const amounts = {
  periodStart: '2026-12-01T00:00:00Z',
  resetAt: '2027-01-01T00:00:00Z',
  ceilingCents: 100,
  settledCents: 99,
  reservedCents: 1,
  attemptedBoundCents: 20,
  configurationId: 'limit',
};

function checksWhichPeriodsApply(reason: typeof causes[number])
{
  const shared = { ...amounts, reason };
  const global = { ...shared, scope: payer.Organisation };
  for (const kind of [period.Day, period.Month])
  {
    const row = { ...global, kind };
    assert.deepEqual(budgetStopReasonSchema.parse(row), row);
  }
  for (const scope of [payer.Group, payer.Assistant])
  {
    const named = { ...shared, scope, scopeId: 'payer' };
    const month = { ...named, kind: period.Month };
    assert.deepEqual(budgetStopReasonSchema.parse(month), month);
    const day = { ...named, kind: period.Day };
    assert.isFalse(budgetStopReasonSchema.safeParse(day).success);
  }
  const invalid = { ...global, kind: period.Unsupported };
  assert.isFalse(budgetStopReasonSchema.safeParse(invalid).success);
}

const stopCauses = it.each(causes);
stopCauses('allows daily stops only across the organisation for %s', checksWhichPeriodsApply);

function rejectsUnrecognisedCause()
{
  const cause = 'unsupported';
  const stop = { ...amounts, scope: payer.Organisation, kind: period.Day, reason: cause };
  assert.isFalse(budgetStopReasonSchema.safeParse(stop).success);
}

it('rejects a spending stop with an unrecognised cause', rejectsUnrecognisedCause);
