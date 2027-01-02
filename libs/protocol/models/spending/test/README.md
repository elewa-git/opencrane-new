# Spending report examples

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Protocol](../../../README.md) › [Model and spending contracts](../../README.md) › [Spending report contracts](../README.md) › Spending report examples

**Reviewing model spending**

Prepare a sample report → **Check its filters and amounts** → Investigate any wrong result

People comparing costs need each spending report to keep its own meaning. These examples
cover all three reports, including empty pages, default filters and the rules for position
zero and the last page. A failure could mean that a report accepts the wrong filter, an
unsafe amount or a field that should stay private.

## What it is responsible for

Reject another report's filters, unexpected fields and unsafe amounts.
Keep the different rules for position zero and the last page.

## Main files

[Report examples](reports.test.ts) cover query defaults, valid rows, empty
pages, distinct amounts and fields that must stay private.

## How it connects

Maintainers run the examples in memory, while separate Server tests verify permission checks
and database reads.

The tests run the [checks](../src/README.md) in memory. Separate
[Server tests](../README.robot.md#verification) verify the permission
checks and database reads.

## How to run or test it

Run `nice -n 10 npx vitest run libs/protocol/models/spending/test` from
the repository root with workspace dependencies installed.
