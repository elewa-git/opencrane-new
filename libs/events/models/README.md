# Model events

[Events](../README.md) checks the records that [Models](../../models/README.md)
uses to explain a charge for a model call.

## What it is responsible for

Check the usage a provider reports. Models decides which prices apply and
whether the saved charge agrees with those prices.

## Main files

[Usage](usage/README.md) checks the numbers of tokens read and written and
the identifier of the price table.

## How it connects

The [reported call](../main/src/examples.ts) and the
[final charge](../main/src/data.ts) use the same fields. The
[budget reader](../../models/main/src/budgets/README.md) checks those
fields again when it rebuilds spending from the event log.

## How to run or test it

Run the [usage checks](usage/README.md#how-to-run-or-test-it) from the repository root.
