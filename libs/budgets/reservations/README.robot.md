# Reservation checks

## Saved calls

Import `readReservation`, `checkedManagedReservation`, `callSchema` and
`reservationSchema` from `@opencrane/budgets-reservations`. Supply the
event from the intended silo and reservation. These functions check
fields after the caller has selected the event.

A managed call needs the dispatch marker, [provider and binding sequence](../../events/models/providers/src/turn-binding.ts),
request identifier and Computer generation. The payer recorded on the
reservation takes precedence over a nested or missing payer on the call.

## Dispatch

Import `requireDispatchReservation` from `@opencrane/budgets-reservations/dispatch`.
The writer checks this before recording permission to send. The reservation must
still be open and match the call, root and any stored request or body identifiers.
An unmetered call can omit a hold. The writer still checks access and spending stops.

## Charge and outcome

Pass the saved charge to `readCharge` and `readOutcome`. Replay combines
the amount in euro cents with the recorded tariff and any measured use.
A missing outcome and an explicitly uncertain outcome have different
meanings. Keep both cases during recovery. Use `SettlementOutcome` from
[`@opencrane/events-budgets/settlements`](../../events/budgets/main/README.robot.md#reservations-and-settlements)
for the stored values. Snapshot errors list the uncertain result first.
Receipt errors list the unsent request first.

## Verification

The [replay tests](../replay/test/budget-replay-fields.test.ts) cover
older holds and incomplete provider choices. The [writer tests](../../../tests/integration/models/recovery/test/budget-recovery.test.ts)
check recovery from storage.
