# Reservation checks

## Saved calls

Import `readReservation`, `checkedManagedReservation`, `callSchema` and
`reservationSchema` from `@opencrane/budgets-reservations`. Supply the
event from the intended silo and reservation. These functions check
fields after the caller has selected the event.

A managed call needs the dispatch marker, provider, binding sequence,
request identifier and Computer generation. The payer recorded on the
reservation takes precedence over a nested or missing payer on the call.

## Charge and outcome

Pass the saved charge to `readCharge` and `readOutcome`. Replay combines
the amount in euro cents with the recorded tariff and any measured use.
A missing outcome and an explicitly uncertain outcome have different
meanings. Keep both cases during recovery.

## Verification

The [replay tests](../replay/test/budget-replay-fields.test.ts) cover
older holds and incomplete provider choices. The [writer tests](../../models/main/test/budget-recovery.test.ts)
check recovery from storage.
