# Budget examples

Pin the accepted forms of a saved stop and a limit request.

## What it is responsible for

Keep the examples independent of the writer so a renamed state breaks a check.

## Main files

[Budget stop tests](budget-stop.test.ts) cover limits with and without a payer,
partial call details and amounts that belong to the wrong call state. They also
check older payer IDs, page size and the exact refusal for a stale choice.

## How it connects

The tests pass replies directly to the [budget checks](../src/budgets.ts).
The [chat tests](../../../connection/socket/test/conversation-frames.test.ts) cover the optional
monthly summary separately.

## How to run or test it

Run `nice -n 10 npx vitest run libs/protocol/models/budgets/test` at the root.
No running service is required.
