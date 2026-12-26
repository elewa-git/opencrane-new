# Reading spending holds

Keep the payer attached to a call while a provider reply is outstanding.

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

## How to run or test it

Run `nice -n 10 npx vitest run libs/budgets/replay/test` from the repository root.
