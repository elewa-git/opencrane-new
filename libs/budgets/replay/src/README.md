# Applying budget changes

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Budgets](../../README.md) › [Budget replay](../README.md) › Applying budget changes

**Controlling AI spending**

Check the saved budget → **Apply each change** → Report current totals

A budget writer that restarts needs to know what has been spent and what is still on hold.
This code works through the saved changes in order to produce those totals for one silo. It
also identifies spending stops.

## What it is responsible for

Check saved call details, calculate the current holds and charges, and
identify spending stops. Leave storage and permission checks to the caller.

## Main files

- [snapshot.ts](snapshot.ts) checks a saved budget or starts with zero authority.
- [state.ts](state.ts) applies each event in order.
- [totals.ts](totals.ts) prices each receipt and sums charges by UTC day, month and payer.
- [state.types.ts](state.types.ts) relates each charge to the call and usage report behind it.
- [Reservations](../../reservations/README.md) checks which call and payer a hold covers.

## How it connects

[Replay](../README.md) reads [event fields](../../../events/README.md)
and uses the [price list](../../../models/pricing/README.md) saved for the call.

### Business logic

```mermaid
flowchart TD
  decision{"Is there a saved budget?"} -->|Yes| yesPath["Check and use it"]
  decision -->|No| noPath["Start with no spending allowance"]
```

- Receipts use the price list saved for the call, and charges are totalled by payer and UTC
  day or month.

## How to run or test it

Run `nice -n 10 npm run typecheck -w @opencrane/budgets-replay` from the repository root.
