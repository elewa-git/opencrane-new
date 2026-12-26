# Saved budget records

These files check reservations and describe every record in a silo's budget stream.

## What it is responsible for

Check the saved request and the provider choice. Leave the decision to allow
a call and the amount to charge to the budget writer.

## Main files

- [Reservations](budget-reservations.ts) checks a hold and the call admitted for dispatch.
- [Definitions](budget-events.ts) pairs each event name with its check and an example.

## How it connects

The [event registry](../../../main/src/registry.ts) reads the definitions.
The checks use [spending rules](../../main/README.md) and the
[provider binding](../../../models/providers/src/turn-binding.ts).

## How to run or test it

Run `nice -n 10 npx vitest run --maxWorkers=1 tests/events/budgets/test/budget-receipts.test.ts`.
See the [package guide](../README.md) for a reservation example.
