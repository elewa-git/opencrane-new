# Final charges

A model call may finish before its cost is known. Reconcile the amount when
evidence arrives so a repeated job cannot charge for the same call twice.

## What it is responsible for

Use the saved evidence to calculate the amount and tell the budget writer
which change needs attention.

## Main files

- [settlement-amount.ts](settlement-amount.ts) checks amounts and usage.
- [settlement-handler.ts](settlement-handler.ts) forwards the saved event ID.

## How it connects

The [dispatcher](../../../../handlers/README.md) delivers work to the handler.
The [budget writer](../budget-writer.ts) orders changes.

## How to run or test it

Run `nice -n 10 npm run typecheck -w libs/models` from the repository root.
