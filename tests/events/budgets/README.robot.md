# Budget integration checks

## Provider choice

Read the turn schemas from `@opencrane/events-computers-turns` and the reservation from
`@opencrane/events/event-lookup`. A turn that names a provider includes a model
and positive binding sequence. The suite checks invalid IDs, fractional sequences
and unsafe integers against both turn schemas and the registered reservation.

## Reservation and settlement

Read `budgetReservedDataSchema` from `@opencrane/events-budgets-records/reservations`
and `budgetSettledDataSchema` from `@opencrane/events-budgets/settlements`.
Assert object identity with the checks for `budget.reserved` and `budget.settled`.
Keep independent wire examples for an unresolved outcome and a call that was
never dispatched. A positive charge for the latter is invalid.

## Verification

Run `nice -n 10 npx vitest run --maxWorkers=1 tests/events/budgets/test`.
The package has development dependencies only. The examples require no services.
