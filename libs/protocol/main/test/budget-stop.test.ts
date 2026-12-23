import { expect, it } from 'vitest';

import { budgetStopStatusSchema } from '../src/index.ts';

// Spell out the wire values here so renaming a label cannot change the contract unnoticed.
const reset = {
  scope: 'global',
  period: 'monthly',
  cause: 'limit_reached',
  remedy: 'ask_admin_or_wait',
  resetAt: '2030-01-01T00:00:00Z',
};
const saved = {
  status: 'stopped',
  stopId: 'stop',
  reasons: [reset, { ...reset, scope: 'assistant', remedy: 'ask_admin' }],
  work: [
    { turnId: 'first', execution: 'not_started' },
    { turnId: 'second', execution: 'stopping' },
    { turnId: 'third', execution: 'ended' },
  ],
  calls: [
    { reference: 'one', status: 'held', heldCents: 0 },
    { reference: 'two', status: 'possibly_sent', heldCents: 100 },
    { reference: 'three', status: 'charged', chargedCents: 0 },
    { reference: 'four', status: 'released' },
  ],
  positions: { stop: 1, turn: null, conversation: 3, computer: 4, budget: 5 },
};

function acceptsStopDetails()
{
  const absent = { status: 'not_stopped' };
  const participant = {
    ...saved,
    calls: [
      { reference: 'one', status: 'held' },
      { reference: 'two', status: 'possibly_sent' },
      { reference: 'three', status: 'charged' },
    ],
  };
  for (const reply of [absent, saved, participant])
    expect(budgetStopStatusSchema.parse(reply)).toEqual(reply);
}

function rejectsInvalidDetails()
{
  const invalid = [
    { ...saved, status: 'not_stopped' },
    { ...saved, status: 'stopping' },
    { ...saved, reasons: [{ ...reset, remedy: 'retry' }] },
    { ...saved, work: [{ turnId: 'first', execution: 'stopped' }] },
    { ...saved, calls: [{ reference: 'one', status: 'settled' }] },
    { ...saved, calls: [{ reference: 'one', status: 'held', chargedCents: 1 }] },
    { ...saved, calls: [{ reference: 'one', status: 'possibly_sent', chargedCents: 1 }] },
    { ...saved, calls: [{ reference: 'one', status: 'charged', heldCents: 1 }] },
    { ...saved, calls: [{ reference: 'one', status: 'released', heldCents: 1 }] },
    { ...saved, calls: [{ reference: 'one', status: 'charged', chargedCents: -1 }] },
  ];
  for (const reply of invalid)
    expect(budgetStopStatusSchema.safeParse(reply).success).toBe(false);
}

it('accepts saved stop details with or without private call amounts', acceptsStopDetails);
it('rejects unrecognised budget states and inconsistent call amounts', rejectsInvalidDetails);
