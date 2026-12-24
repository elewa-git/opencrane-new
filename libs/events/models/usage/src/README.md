# Token counts

The event writer and budget reader need the same fields to check usage after a restart.

## What it is responsible for

Check the usage fields in memory. Leave pricing to Models.

## Main files

[model-usage.ts](model-usage.ts) checks token counts and the price table identifier.

## How it connects

[Events](../../../main/README.md) and
[Models](../../../../models/main/src/budgets/README.md) import the schema directly.
It uses Zod to reject unexpected fields and invalid counts.

## How to run or test it

Run the [package checks](../README.md#how-to-run-or-test-it) from the repository root.
