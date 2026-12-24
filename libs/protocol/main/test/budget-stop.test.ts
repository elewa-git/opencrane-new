import { assert, it } from 'vitest';

import {
  budgetChoicesQuerySchema, budgetCommandSchema, budgetStopStatusSchema,
} from '../src/budgets.ts';

// Spell out the wire values here so renaming a label cannot change the contract unnoticed.
const limitScope = {
  Organisation: 'global',
  Group: 'paying_group',
  Assistant: 'assistant',
  Unsupported: 'member',
} as const;

const stopReply = {
  Saved: 'stopped',
  Absent: 'not_stopped',
  Unsupported: 'stopping',
} as const;

const call = {
  Reserved: 'held',
  Uncertain: 'possibly_sent',
  Charged: 'charged',
  Released: 'released',
  Unsupported: 'settled',
} as const;

const stopDetails = {
  Monthly: 'monthly',
  Limit: 'limit_reached',
  Wait: 'ask_admin_or_wait',
  Contact: 'ask_admin',
} as const;

const execution = {
  Prevented: 'not_started',
  Stopping: 'stopping',
  Ended: 'ended',
} as const;

const reset = {
  scope: limitScope.Organisation,
  period: stopDetails.Monthly,
  cause: stopDetails.Limit,
  remedy: stopDetails.Wait,
  resetAt: '2030-01-01T00:00:00Z',
};
const saved = {
  status: stopReply.Saved,
  stopId: 'stop',
  reasons: [reset, { ...reset, scope: limitScope.Assistant, remedy: stopDetails.Contact }],
  work: [
    { turnId: 'first', execution: execution.Prevented },
    { turnId: 'second', execution: execution.Stopping },
    { turnId: 'third', execution: execution.Ended },
  ],
  calls: [
    { reference: 'one', status: call.Reserved, heldCents: 0 },
    { reference: 'two', status: call.Uncertain, heldCents: 100 },
    { reference: 'three', status: call.Charged, chargedCents: 0 },
    { reference: 'four', status: call.Released },
  ],
  positions: { stop: 1, turn: null, conversation: 3, computer: 4, budget: 5 },
};

function acceptsStopDetails()
{
  const absent = { status: stopReply.Absent };
  const participant = {
    ...saved,
    calls: [
      { reference: 'one', status: call.Reserved },
      { reference: 'two', status: call.Uncertain },
      { reference: 'three', status: call.Charged },
    ],
  };
  for (const reply of [absent, saved, participant])
    assert.deepEqual(budgetStopStatusSchema.parse(reply), reply);
}

function rejectsInvalidDetails()
{
  const invalid = [
    { ...saved, status: stopReply.Absent },
    { ...saved, status: stopReply.Unsupported },
    { ...saved, reasons: [{ ...reset, remedy: 'retry' }] },
    { ...saved, work: [{ turnId: 'first', execution: 'stopped' }] },
    { ...saved, calls: [{ reference: 'one', status: call.Unsupported }] },
    { ...saved, calls: [{ reference: 'one', status: call.Reserved, chargedCents: 1 }] },
    { ...saved, calls: [{ reference: 'one', status: call.Uncertain, chargedCents: 1 }] },
    { ...saved, calls: [{ reference: 'one', status: call.Charged, heldCents: 1 }] },
    { ...saved, calls: [{ reference: 'one', status: call.Released, heldCents: 1 }] },
    { ...saved, calls: [{ reference: 'one', status: call.Charged, chargedCents: -1 }] },
  ];
  for (const reply of invalid)
    assert.isFalse(budgetStopStatusSchema.safeParse(reply).success);
}

it('accepts saved stop details with or without private call amounts', acceptsStopDetails);
it('rejects unrecognised budget states and inconsistent call amounts', rejectsInvalidDetails);

/** Only a group or an assistant needs a named choice. */
function checkBudgetScopes()
{
  const budget = { commandId: 'budget', expectedSequence: 5, ceilingCents: 0 };
  const global = { ...budget, scope: limitScope.Organisation, dailyCeilingCents: 10 };
  assert.deepEqual(budgetCommandSchema.parse(global), global);
  assert.isFalse(budgetChoicesQuerySchema.safeParse({ kind: limitScope.Organisation }).success);
  for (const scope of [limitScope.Group, limitScope.Assistant])
  {
    const choice = { ...budget, scope, scopeId: 'payer' };
    assert.deepEqual(budgetCommandSchema.parse(choice), choice);
    assert.isFalse(budgetCommandSchema.safeParse({ ...budget, scope }).success);
    assert.strictEqual(budgetChoicesQuerySchema.parse({ kind: scope }).kind, scope);
  }
  const invalid = { ...budget, scope: limitScope.Unsupported };
  assert.isFalse(budgetCommandSchema.safeParse(invalid).success);
}

it('distinguishes organisation limits from named payers', checkBudgetScopes);
