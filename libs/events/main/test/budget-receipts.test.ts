import { expect, it } from 'vitest';
import { budgetReservedDataSchema } from '@opencrane/events-budgets-records/reservations';
import { budgetSettledDataSchema } from '@opencrane/events-budgets/settlements';
import { getEventDefinition } from '../src/event-lookup.ts';

/** Every reader must recognise the same hold and the same unresolved settlement as the writer. */
function usesRecordedSchemas()
{
  const reserved = getEventDefinition('budget.reserved');
  const settled = getEventDefinition('budget.settled');
  expect(reserved?.dataSchema).toBe(budgetReservedDataSchema);
  expect(settled?.dataSchema).toBe(budgetSettledDataSchema);
  const hold = budgetReservedDataSchema.parse(reserved?.example);
  const receipt = { reservationId: hold.reservationId, permitId: hold.permitId, settledCents: 0 };
  const open = { ...receipt, outcome: 'unknown' };
  expect(budgetSettledDataSchema.parse(open)).toStrictEqual(open);
  const release = { ...receipt, outcome: 'not_dispatched' };
  expect(budgetSettledDataSchema.parse(release)).toStrictEqual(release);
  const invalid = { ...release, settledCents: 1 };
  expect(budgetSettledDataSchema.safeParse(invalid).success).toBe(false);
}

it('shares reservation and settlement checks with the event catalogue', usesRecordedSchemas);
