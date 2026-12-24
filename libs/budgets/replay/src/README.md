# Applying budget changes

Use the saved record to update the running budget for a single silo.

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

## How to run or test it

Run `nice -n 10 npm run typecheck -w @opencrane/budgets-replay` from the repository root.
