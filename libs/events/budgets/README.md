# Budget events

[OpenCrane](../../../README.md) › [Libraries](../../README.md) › [Events](../README.md) › Budget events

**Tracking and replaying silo spending**

Record a budget decision → **Check saved spending records** → Rebuild silo balances on replay

A silo's budget history must explain which limits applied, what was reserved and what was
charged. This area checks those saved records so that replay can rebuild the spending. Only
the private budget writer can change the budget.

## What it is responsible for

Keep limits, reservations and charges readable during replay. The
[budget writer](../../models/main/src/budgets/actor.ts) alone changes the budget.

## Main files

- [Spending checks](main/README.md) cover ceilings, turn allowances, stops and payments.
- [Budget records](records/README.md) connect model calls to reservations and register
  all the budget events with examples.

## How it connects

The [registry](../main/src/registry.ts) checks data against those definitions.
[Replay](../../budgets/replay/README.md) reads the same records to rebuild spending.
Only the reservation and dispatch checks need the [provider choice](../models/providers/README.md).

<details>
<summary>Technical details</summary>

These parts of [Events](../README.md) check the records that explain a silo's spending.

</details>

## How to run or test it

Run `nice -n 10 npx vitest run --maxWorkers=1 libs/events/budgets/main/test` for spending
checks and `nice -n 10 npm run check:events` for the catalogue.
