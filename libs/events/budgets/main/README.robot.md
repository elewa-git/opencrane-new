# Budget record contracts

## Limits and periods

Import `BudgetEventType.CeilingSet` from `@opencrane/events-fields/budget`.
Import `budgetCeilingSetDataSchema`, `BudgetPeriod` and `BudgetStopCause` from
`@opencrane/events-budgets/limits`. Use the name to recognise a saved limit
and the schema to check its data. A global ceiling omits `scopeId`.
A paying group or assistant ceiling requires it. The period start includes
a time zone. Only global stops support a daily limit.

Use `budgetStopPeriodSchema` and `budgetStopCauseSchema` for the period and
cause that may appear in a stop. The saved fields are `kind` and `reason`.
When checking a complete record use `budgetStopReasonSchema`. It also limits
groups and assistants to monthly stops.

`budgetExhaustedDataSchema` reads the original scope alone, one to four
reasons with optional work, or an existing `stopId` with the affected work.
Work always names both a conversation and a turn. Each detailed reason records
the period, configuration, ceiling, amount settled, amount reserved and
attempted cost in cents.

## Allowances and stops

Use `@opencrane/events-budgets/roots`. A root allowance is an integer from
1 to 1,000 cents. A maintenance allowance binds the task named by
`maintenanceBudgetTask` to the provider and price table selected for the run.
`budgetCallRetrySchema` accepts older reservations without a dispatch marker,
expiry or retry hashes.

Use `BudgetSourceStopReason` for a stop caused by an earlier event. Record its
subject, positive position and event ID. Use `BudgetRootStopReason` for a failed
allowance check, a ceiling stop or an exceeded reservation.

## Reservations and settlements

Use `@opencrane/events-budgets-records/reservations` for `budgetReservedDataSchema`
and `budgetCallDispatchAdmittedDataSchema`. Both need the
[provider binding](../../models/providers/src/turn-binding.ts). A model request
can omit that binding or carry both the provider and its positive sequence.

Use `@opencrane/events-budgets/settlements` for `budgetReservationExpiredDataSchema`
and `budgetSettledDataSchema`. Expiry closes the reservation to new sends.
Import `SettlementOutcome` from the same path when comparing a receipt
with a saved hold. `NotDispatched` means the request was never sent and
has zero cost. `Unknown` leaves the result unresolved. An older receipt
can omit the outcome altogether. Usage evidence is allowed
only for a positive charge and follows the [model usage](../../models/usage/README.md)
contract. The writer validates costs against the price table.
