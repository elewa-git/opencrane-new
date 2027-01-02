/** @file Keep the reservation and settlement checks identical across the registry and writer. */

import { deepStrictEqual } from 'node:assert/strict';

import { assert, it } from 'vitest';

import { budgetReservedDataSchema } from '@opencrane/events-budgets-records/reservations';
import { budgetSettledDataSchema } from '@opencrane/events-budgets/settlements';
import { getEventDefinition } from '@opencrane/events/event-lookup';

const unresolved = 'unknown';
const notDispatched = 'not_dispatched';

/** Every reader must recognise the same hold and the same unresolved settlement as the writer. */
function usesRecordedSchemas()
{
  const reserved = getEventDefinition('budget.reserved');
  const settled = getEventDefinition('budget.settled');
  assert.strictEqual(reserved?.dataSchema, budgetReservedDataSchema);
  assert.strictEqual(settled?.dataSchema, budgetSettledDataSchema);
  const hold = budgetReservedDataSchema.parse(reserved?.example);
  const receipt = { reservationId: hold.reservationId, permitId: hold.permitId, settledCents: 0 };
  const open = { ...receipt, outcome: unresolved };
  deepStrictEqual(budgetSettledDataSchema.parse(open), open);
  const release = { ...receipt, outcome: notDispatched };
  deepStrictEqual(budgetSettledDataSchema.parse(release), release);
  const invalid = { ...release, settledCents: 1 };
  assert.isFalse(budgetSettledDataSchema.safeParse(invalid).success);
}

it('shares reservation and settlement checks with the event catalogue', usesRecordedSchemas);
