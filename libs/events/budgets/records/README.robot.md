# Budget reservations and registration

## Reservation and dispatch

Import `budgetReservedDataSchema` and `budgetCallDispatchAdmittedDataSchema` from
`@opencrane/events-budgets-records/reservations`. Both reject extra fields.
A reservation carries a permit ID, paying group, assistant and amount in euro cents.
New model calls record zero. Older holds can carry a positive amount.
The [retry fields](../main/src/budget-root.ts) can be absent on older records.

A reservation can omit `modelCall`. Dispatch requires it, including its `payingGroupId`.
A model call with a provider must also carry a positive `bindingSequence`.
The [provider check](../../models/providers/src/turn-binding.ts) allows both fields
to be absent. Passing the check does not grant permission to call a provider.

## Registry and replay

Import `budgetEvents` from `@opencrane/events-budgets-records/definitions` in the
[registry](../../main/src/registry.ts). Each definition uses an event name from
`@opencrane/events-fields/budget` and an example checked during registration.
Use [spending checks](../main/README.robot.md) directly for allowances, stops,
periods, expiry and settlement. Only the silo's budget writer appends these events.

## Verification

Run `nice -n 10 npm run check:events` to compare the registry with the catalogue.
Run `nice -n 10 npx vitest run --maxWorkers=1 tests/events/budgets/test/budget-receipts.test.ts`
for the recorded charges and the evidence that supports them.
