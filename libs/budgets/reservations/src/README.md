# Reading spending holds

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Budgets](../../README.md) › [Budget reservations](../README.md) › Reading spending holds

**Controlling AI spending**

Hold money for a call → **Read the saved hold** → Check the reported charge

A provider's reply may arrive long after a call begins. This code reads the saved hold so
the original payer stays attached while the reply is outstanding. It also checks the details
needed to identify the call and read its charge.

## What it is responsible for

Check the saved fields needed to identify a call and read a charge.
The caller matches receipts to holds and updates spending.

## Main files

[Reservation checks](reservation.ts) read the saved hold, call and outcome.

[Dispatch checks](dispatch.ts) use only the [recorded holds](dispatch.types.ts) to
check that a reservation matches a planned call.

## How it connects

[Replay](../../replay/src/README.md) supplies an event. The checks use
[the event envelope](../../../events/envelope/src/envelope.ts) and
[measured usage](../../../events/models/usage/README.md) without doing I/O.

### Business logic

- The checks read supplied records and make no outside connections.

## How to run or test it

Run `nice -n 10 npx vitest run libs/budgets/replay/test` from the repository root.
