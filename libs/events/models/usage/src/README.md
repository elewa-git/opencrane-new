# Token counts

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Events](../../../README.md) › [Model events](../../README.md) › [Model usage records](../README.md) › Token counts

**Accounting for AI model spending**

Receive reported usage → **Validate each usage field** → Models prices the usage

A charge may need checking again after a restart, long after the model replied. This source
folder holds the single definition of a valid usage record. The event writer and budget
reader therefore read the same counts in the same way.

## What it is responsible for

Check the usage fields in memory. Leave pricing to Models.

## Main files

[model-usage.ts](model-usage.ts) checks token counts and the price table identifier.

## How it connects

[Budget events](../../../budgets/main/README.md),
[Effects](../../../effects/README.md) and
[Budget reservations](../../../../budgets/reservations/README.md) import the schema directly.
It uses Zod to reject unexpected fields and invalid counts.

### Business logic

- A record must identify its price table, while pricing itself stays with Models.

## How to run or test it

Run the [package checks](../README.md#how-to-run-or-test-it) from the repository root.
