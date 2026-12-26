# Spending report examples

Check all three spending reports with independent examples.

## What it is responsible for

Reject another report's filters, unexpected fields and unsafe amounts.
Keep the different rules for position zero and the last page.

## Main files

[Report examples](reports.test.ts) cover query defaults, valid rows, empty
pages, distinct amounts and fields that must stay private.

## How it connects

The tests run the [checks](../src/README.md) in memory. Separate
[Server tests](../README.robot.md#verification) verify the permission
checks and database reads.

## How to run or test it

Run `nice -n 10 npx vitest run libs/protocol/models/spending/test` from
the repository root with workspace dependencies installed.
