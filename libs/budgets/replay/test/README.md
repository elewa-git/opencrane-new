# Budget replay examples

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Budgets](../../README.md) › [Budget replay](../README.md) › Budget replay examples

**Controlling AI spending**

Start with an empty budget → **Apply sample saved events** → Check the rebuilt budget

These tests check how individual saved details affect a rebuilt budget. A failure could mean
that older records can no longer be read, an incomplete call is accepted, or the wrong payer
or charge survives a restart.

## What it is responsible for

Keep earlier records readable and reject incomplete calls. Check the
sequence, payer and largest charge that survive replay.

## Main files

[budget-replay-fields.test.ts](budget-replay-fields.test.ts) applies saved
holds, charges and spending limits to an empty budget.

## How it connects

These tests use [replay](../src/README.md) and the [saved tariff](../../../models/pricing/README.md).
They require no live provider.

<details>
<summary>Technical details</summary>

Check the effects of individual saved fields before a writer or database
depends on them.

</details>

## How to run or test it

Run `nice -n 10 npx vitest run libs/budgets/replay/test` from the repository root.
