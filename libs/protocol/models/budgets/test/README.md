# Budget examples

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Protocol](../../../README.md) › [Model and spending contracts](../../README.md) › [Budget requests and replies](../README.md) › Budget examples

**Controlling model spending**

Write an example reply → **Run it through the budget checks** → Fix any broken agreement

When work stops because of a spending limit, the person waiting needs an accurate reason.
These examples protect the agreed details of saved stops and limit requests. A failure could
mean a state was renamed, an older payer ID became unreadable, or an amount was accepted for
the wrong call state.

## What it is responsible for

Keep the examples independent of the writer so a renamed state breaks a check.

## Main files

[Budget stop tests](budget-stop.test.ts) cover limits with and without a payer,
partial call details and amounts that belong to the wrong call state. They also
check older payer IDs, page size and the exact refusal for a stale choice.

## How it connects

Maintainers run these examples against the budget checks without starting a service, and
separate chat tests cover the optional monthly summary.

The tests pass replies directly to the [budget checks](../src/budgets.ts).
The [chat tests](../../../connection/socket/test/conversation-frames.test.ts) cover the optional
monthly summary separately.

## How to run or test it

Run `nice -n 10 npx vitest run libs/protocol/models/budgets/test` at the root.
No running service is required.
